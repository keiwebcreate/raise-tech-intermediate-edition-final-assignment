require "rails_helper"

RSpec.describe "通常の投稿 API から記事の編集を断る（#120）", type: :request, openapi: false do
  include ArticleHelpers

  it "本文・画像・本を送っても type の422で何も変更しない" do
    user = create(:user)
    article = published_article(user: user)
    original = article.attributes
    post_original = article.post.attributes
    sign_in(user)
    expect(TemporaryImage).not_to receive(:copy)
    patch "/api/posts/#{article.post_id}", params: { content: "変更", media: [ tmp_image_key(user) ], bookId: create(:book).id }, as: :json
    expect(response).to have_http_status(:unprocessable_content)
    expect(response.parsed_body).to eq("code" => "VALIDATION_ERROR", "message" => "入力内容を確認してください",
      "errors" => [ field_error("type", "投稿の種類を選び直してください") ])
    expect(article.reload.attributes).to eq(original)
    expect(article.post.reload.attributes).to eq(post_original)
    expect(PostMedium.where(post_id: article.post_id)).to be_empty
  end
end

RSpec.describe "動画の編集API", type: :request do
  around { |example| freeze_time { example.run } }
  let(:user) { create(:user) }
  let(:target) { create(:post, user: user) }
  before { sign_in(user) }

  it "動画を足すと200のmediaで返す" do
    allow(PostVideo).to receive(:store)
    patch "/api/posts/#{target.id}", params: { media: [ tmp_video_key(user) ] }, as: :json
    expect(response).to have_http_status(:ok)
    medium = PostMedium.sole
    expect(response.parsed_body["media"]).to eq([ { "type" => "video", "key" => medium.s3_key,
                                                     "url" => MediaStorage.url(medium.s3_key) } ])
    expect(PostVideo).to have_received(:store).with(tmp_video_key(user), to: medium.s3_key).once
  end

  [ "MP4 の動画を選んでください", "動画は100MB・2分20秒までです" ].each do |message|
    it "動画の検査エラー #{message} はmediaの422で、投稿を変えない" do
      allow(PostVideo).to receive(:store).and_raise(PostVideo::Rejected, message)
      original = target.content
      patch "/api/posts/#{target.id}", params: { content: "変更", media: [ tmp_video_key(user) ] }, as: :json
      expect(response).to have_http_status(:unprocessable_content)
      expect(response.parsed_body).to include("code" => "VALIDATION_ERROR",
        "errors" => [ { "field" => "media", "message" => message } ])
      expect(target.reload.content).to eq(original)
    end
  end

  [ :tool, :s3 ].each do |failure|
    it "#{failure} 障害は500で、元の投稿を保つ" do
      error = failure == :tool ? VideoCommand::Unavailable.new : Aws::S3::Errors::ServiceError.new(nil, "失敗")
      allow(PostVideo).to receive(:store).and_raise(error)
      original = target.content
      patch "/api/posts/#{target.id}", params: { content: "変更", media: [ tmp_video_key(user) ] }, as: :json
      expect(response).to have_http_status(:internal_server_error)
      expect(target.reload.content).to eq(original)
    end
  end
end

# 投稿を直す（post.md 4.4・7.2）。細かい確かめは PostEditor の spec に書き、ここは API の受け渡しを見る
RSpec.describe "投稿の API：直す", type: :request do
  let(:user) { create(:user) }
  let(:book) { create(:book) }
  let(:target) { create(:post, user: user, book: book, content: "はじめの本文", created_at: 1.day.ago) }

  before { sign_in(user) }

  def edit(id = target.id, **params)
    patch "/api/posts/#{id}", params: params, as: :json
  end

  describe "PATCH /api/posts/{id}" do
    it "送った項目だけ変えて、editedAt の入った Post を返す" do
      edit(content: "直した本文")

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body).to include("content" => "直した本文", "mine" => true)
      expect(response.parsed_body["book"]).to include("id" => book.id)
      expect(response.parsed_body["editedAt"]).to be_present
      expect(response.parsed_body["createdAt"]).to eq(target.reload.created_at.iso8601(3))
    end

    it "何も変わらなければ editedAt は null" do
      edit(content: "はじめの本文", type: "article", groupId: 1)

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body).to include("type" => "normal", "editedAt" => nil)
    end

    it "media で画像を足す・外すと、直したあとの media を返す" do
      kept = create(:post_medium, post: target, position: 1).s3_key
      removed = create(:post_medium, post: target, position: 2).s3_key

      expect { edit(media: [ tmp_image_key(user), kept ]) }
        .to have_enqueued_job(S3ObjectsDeleteJob).with([ removed ])

      expect(response).to have_http_status(:ok)
      keys = response.parsed_body["media"].map { |item| item["key"] }
      expect(keys).to eq(PostMedium.order(:position).pluck(:s3_key))
      expect(keys.last).to eq(kept)
      expect(response.parsed_body["editedAt"]).to be_present
    end

    it "ふつうの投稿に event があれば 422" do
      edit(content: "直した本文", event: { title: "新しい題名" })

      expect(response).to have_http_status(:unprocessable_content)
      expect(response.parsed_body["errors"])
        .to eq([ { "field" => "event", "message" => "イベントの内容が正しくありません" } ])
      expect(target.reload.content).to eq("はじめの本文")
    end

    it "bookId: null で本を外す" do
      edit(bookId: nil)

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body["book"]).to be_nil
    end

    it "本文が文字でなければ 422（送っていないことにしない）", openapi: false do
      # 1つの例で同じ API を何回も呼ぶので、N+1 の見張り（Prosopite）は止める
      Prosopite.pause do
        [ 1, [ "a" ], { a: "b" }, nil ].each do |value|
          edit(content: value)

          expect(response).to have_http_status(:unprocessable_content), "content: #{value.inspect}"
        end
      end
      expect(target.reload.content).to eq("はじめの本文")
    end

    it "bookId が配列や文字なら 404（送っていないことにしない）", openapi: false do
      # 1つの例で同じ API を何回も呼ぶので、N+1 の見張り（Prosopite）は止める
      Prosopite.pause do
        [ [ book.id ], "#{book.id}abc", { id: book.id } ].each do |value|
          edit(bookId: value)

          expect(response).to have_http_status(:not_found), "bookId: #{value.inspect}"
        end
      end
    end

    it "入力の誤りは項目ごとの 422" do
      edit(content: "", media: [ "tmp/1/a.webp" ])

      expect(response).to have_http_status(:unprocessable_content)
      expect(response.parsed_body["errors"]).to contain_exactly(
        { "field" => "content", "message" => "本文を入力してください" },
        { "field" => "media", "message" => "画像・動画が見つかりません。選び直してください" }
      )
    end

    it "他人の投稿は 404 で、変わらない" do
      other = create(:post, content: "他人の本文")

      edit(other.id, content: "書き換え")

      expect(response).to have_http_status(:not_found)
      expect(response.parsed_body["code"]).to eq("POST_NOT_FOUND")
      expect(other.reload.content).to eq("他人の本文")
    end

    it "投稿が見つからなくても、アカウントの不一致を先に 409 で返す", openapi: false do
      other = create(:user)

      patch "/api/posts/0", params: { content: "直した本文" }, headers: { "X-User-Id" => other.id.to_s }, as: :json

      expect(response).to have_http_status(:conflict)
      expect(response.parsed_body["code"]).to eq("USER_CHANGED")
    end

    it "ログインしていなければ 401" do
      cookies.delete("access_token")

      edit(content: "直した本文")

      expect(response).to have_http_status(:unauthorized)
      expect(target.reload.content).to eq("はじめの本文")
    end
  end
end

RSpec.describe "投稿の API：退会後の編集と削除", type: :request, openapi: false do
  include GroupPostsHelpers
  let(:user) { create(:user) }
  let(:group) { create(:group, :approval) }
  let(:target) { create(:post, user: user, group: group) }
  before do
    create(:group_membership, group: group, user: user)
    target
    GroupMembership.where(group_id: group.id, user_id: user.id).delete_all
    sign_in(user)
  end

  [ nil, 0 ].each do |value|
    it "PATCH の groupId=#{value.inspect} を無視し、退会後も自分の本文を直せる" do
      patch "/api/posts/#{target.id}", params: { groupId: value, content: "直した本文" }, as: :json
      expect(response).to have_http_status(:ok)
      expect(target.reload).to have_attributes(group_id: group.id, content: "直した本文")
      expect(response.parsed_body.fetch("group")).to eq(group_option(group))
    end
  end

  it "退会後も自分の投稿を削除できる" do
    delete "/api/posts/#{target.id}"
    expect(response).to have_http_status(:no_content)
    expect(Post.exists?(target.id)).to be(false)
  end
end

RSpec.describe "投稿の API：グループ投稿の更新", type: :request do
  include GroupPostsHelpers

  it "投稿を更新して Post を返す" do
    user = create(:user)
    group = create(:group, :approval, owner: user)
    target = create(:post, user: user, group: group)
    sign_in(user)

    patch "/api/posts/#{target.id}", params: { content: "更新した本文" }, as: :json

    expect(response).to have_http_status(:ok)
    expect(response.parsed_body).to include("id" => target.id, "content" => "更新した本文", "group" => group_option(group))
    expect(target.reload.group_id).to eq(group.id)
  end
end
