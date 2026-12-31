require "rails_helper"

RSpec.describe "動画の投稿API", type: :request do
  include ServerLimitsHelpers
  include GroupPostsHelpers
  let(:user) { create(:user) }
  before { sign_in(user) }

  it "動画が混雑すると429 MEDIA_BUSYで一時キーを残す（#138）" do
    stub_video_processing
    key = tmp_video_key(user)
    other_key = tmp_video_key(create(:user), "b")
    scheduled = []
    allow(S3ObjectsDeleteJob).to receive(:schedule) { |keys| scheduled.concat(keys) }
    with_video_in_progress(other_key) do
      post "/api/posts", params: { type: "normal", content: "動画", media: [ key ], requestKey: "c" * 32 }, as: :json
      aggregate_failures do
        expect(response).to have_http_status(:too_many_requests)
        expect(response.parsed_body).to eq("code" => "MEDIA_BUSY",
          "message" => "ただいま混み合っています。少し待ってから、もう一度お試しください", "errors" => [])
        expect(Post.count).to eq(0)
        expect(scheduled).not_to include(key, other_key)
        expect(MediaStorage).not_to have_received(:size).with(key)
        expect(MediaStorage).not_to have_received(:download)
        expect(MediaStorage).not_to have_received(:put)
      end
    end
  end

  it "混雑のあと同じ内容と番号で送り直せば201（#138）", openapi: false do
    stub_video_processing
    key = tmp_video_key(user)
    params = { type: "normal", content: "動画", media: [ key ], requestKey: "c" * 32 }
    Prosopite.pause do
      with_video_in_progress(tmp_video_key(user, "b")) do
        post "/api/posts", params: params, as: :json
        aggregate_failures do
          expect(response).to have_http_status(:too_many_requests)
          expect(Post.count).to eq(0)
        end
      end
      post "/api/posts", params: params, as: :json
      expect(response).to have_http_status(:created)
      expect(Post.count).to eq(1)
      expect(Post.sole.request_key).to eq("c" * 32)
      expect(PostMedium.sole.media_type).to eq("video")
    end
  end

  it "動画の確かめが画像の処理を待ちきれないと429で、一時キーを残して送り直せる（#138）", openapi: false do
    stub_const("HeavyMedia::WAIT_SECONDS", 0.05)
    stub_video_processing
    allow(VideoInspector).to receive(:call).and_call_original # 本物を通して、LOCK の順番待ちまで進める
    key = tmp_video_key(user)
    params = { type: "normal", content: "動画", media: [ key ], requestKey: "c" * 32 }
    scheduled = []
    allow(S3ObjectsDeleteJob).to receive(:schedule) { |keys| scheduled.concat(keys) }
    Prosopite.pause do
      with_media_lock do
        post "/api/posts", params: params, as: :json
        aggregate_failures do
          expect(response).to have_http_status(:too_many_requests)
          expect(response.parsed_body).to eq("code" => "MEDIA_BUSY",
            "message" => "ただいま混み合っています。少し待ってから、もう一度お試しください", "errors" => [])
          expect(Post.count).to eq(0)
          expect(scheduled).not_to include(key)
          expect(MediaStorage).to have_received(:download)
          expect(MediaStorage).not_to have_received(:put)
        end
      end
      stub_video_processing
      post "/api/posts", params: params, as: :json
      expect(response).to have_http_status(:created)
      expect(Post.count).to eq(1)
    end
  end

  it "280文字以内の93種類は投稿して全種類記録できる（#138）", openapi: false do
    names = (0...93).map { |index| (0x4e00 + index).chr(Encoding::UTF_8) }
    content = "文 #{names.map { |name| "##{name}" }.join(' ')}"
    expect(content.length).to eq(280)
    post "/api/posts", params: { type: "normal", content: content }, as: :json
    expect(response).to have_http_status(:created)
    expect(PostHashtag.count).to eq(93)
    expect(Hashtag.pluck(:name)).to match_array(names)
  end

  [ "normal", "event" ].each do |type|
    it "#{type} 投稿の動画を201のmediaで返す" do
      allow(PostVideo).to receive(:store)
      params = { type: type, content: "動画", media: [ tmp_video_key(user) ] }
      params[:event] = event_input.transform_keys { |key| key.to_s.camelize(:lower) } if type == "event"
      post "/api/posts", params: params, as: :json
      expect(response).to have_http_status(:created)
      medium = PostMedium.sole
      expect(response.parsed_body["media"]).to eq([ { "type" => "video", "key" => medium.s3_key,
                                                       "url" => MediaStorage.url(medium.s3_key) } ])
      expect(response.parsed_body["event"].present?).to be(type == "event")
      expect(PostVideo).to have_received(:store).with(tmp_video_key(user), to: medium.s3_key).once
    end
  end

  [ "MP4 の動画を選んでください", "動画は100MB・2分20秒までです" ].each do |message|
    it "動画の検査エラー #{message} はmediaの422" do
      allow(PostVideo).to receive(:store).and_raise(PostVideo::Rejected, message)
      post "/api/posts", params: { type: "normal", content: "動画", media: [ tmp_video_key(user) ] }, as: :json
      expect(response).to have_http_status(:unprocessable_content)
      expect(response.parsed_body).to include("code" => "VALIDATION_ERROR",
        "errors" => [ { "field" => "media", "message" => message } ])
      expect(Post.count).to eq(0)
    end
  end

  [ "画像と動画は一緒に投稿できません", "動画は1本までです" ].each do |message|
    it "#{message} をmediaの422にする" do
      keys = message.start_with?("画像") ? [ tmp_image_key(user), tmp_video_key(user) ] : [ tmp_video_key(user), tmp_video_key(user, "b") ]
      post "/api/posts", params: { type: "normal", content: "動画", media: keys }, as: :json
      expect(response).to have_http_status(:unprocessable_content)
      expect(response.parsed_body["errors"]).to eq([ { "field" => "media", "message" => message } ])
      expect(Post.count).to eq(0)
    end
  end

  it "一時動画がもうなければmediaの422" do
    allow(PostVideo).to receive(:store).and_raise(MediaStorage::NotFound)
    post "/api/posts", params: { type: "normal", content: "動画", media: [ tmp_video_key(user) ] }, as: :json
    expect(response).to have_http_status(:unprocessable_content)
    expect(response.parsed_body["errors"])
      .to eq([ { "field" => "media", "message" => "画像・動画が見つかりません。選び直してください" } ])
  end

  [ :tool, :s3 ].each do |failure|
    it "#{failure} 障害は500で、投稿を残さない" do
      error = failure == :tool ? VideoCommand::Unavailable.new : Aws::S3::Errors::ServiceError.new(nil, "失敗")
      allow(PostVideo).to receive(:store).and_raise(error)
      post "/api/posts", params: { type: "normal", content: "動画", media: [ tmp_video_key(user) ] }, as: :json
      expect(response).to have_http_status(:internal_server_error)
      expect(Post.count).to eq(0)
    end
  end
end

# 投稿する（post.md 7.2）。細かい入力の確かめは PostCreator の spec に書き、ここは API の受け渡しを見る
RSpec.describe "投稿の API：作る", type: :request do
  let(:user) { create(:user) }
  let(:book) { create(:book) }

  before { sign_in(user) }

  include_examples "送り直しの番号を受ける API", Post

  it "同じ番号の投稿は、本や入力の確かめより先に返す", openapi: false do
    Prosopite.pause do
      submit(requestKey: "a" * 32)
      first = response.parsed_body
      submit(requestKey: "a" * 32, bookId: 0, content: "", media: [ "invalid" ])
      expect(response).to have_http_status(:created)
      expect(response.parsed_body).to eq(first)
      expect(Post.count).to eq(1)
    end
  end

  def submit(headers: {}, **params)
    post "/api/posts", params: { type: "normal", content: "はじめての投稿" }.merge(params), headers: headers, as: :json
  end

  describe "POST /api/posts" do
    it "本を付けて投稿すると 201 で Post を返す" do
      submit(bookId: book.id)

      expect(response).to have_http_status(:created)
      created = Post.sole
      expect(response.parsed_body).to eq(
        "id" => created.id, "type" => "normal", "content" => "はじめての投稿",
        "author" => { "id" => user.id, "username" => user.username, "displayName" => user.display_name,
                      "iconUrl" => nil },
        "book" => { "id" => book.id, "title" => book.title, "authors" => book.authors,
                    "publisher" => book.publisher, "publishedYear" => book.published_year,
                    "isbn13" => book.isbn13, "source" => book.source },
        "createdAt" => created.created_at.iso8601(3), "editedAt" => nil, "mine" => true, "canDelete" => true,
        "media" => [], "group" => nil, "article" => nil,
        "likeCount" => 0, "liked" => false, "commentCount" => 0, "event" => nil,
        "repostCount" => 0, "reposted" => false, "canRepost" => true
      )
    end

    it "画像を付けて投稿すると、送った順の media を返す" do
      submit(media: [ tmp_image_key(user, "a"), tmp_image_key(user, "b") ])

      expect(response).to have_http_status(:created)
      keys = PostMedium.order(:position).pluck(:s3_key)
      media = response.parsed_body["media"]
      expect(media.map(&:keys)).to all(contain_exactly("type", "key", "url"))
      expect(media.map { |item| item.values_at("type", "key") }).to eq(keys.map { |key| [ "image", key ] })
      expect(media.first["url"]).to include(keys.first, "X-Amz-Expires=3600")
    end

    it "本なしでも投稿できる" do
      submit

      expect(response).to have_http_status(:created)
      expect(response.parsed_body["book"]).to be_nil
    end

    it "ない本は 404" do
      submit(bookId: 0)

      expect(response).to have_http_status(:not_found)
      expect(response.parsed_body["code"]).to eq("BOOK_NOT_FOUND")
    end

    it "整数でない bookId は 404", openapi: false do
      # 1つの例で同じ API を何回も呼ぶので、N+1 の見張り（Prosopite）は止める
      Prosopite.pause do
        [ "#{book.id}abc", [ book.id ] ].each do |value|
          submit(bookId: value)

          expect(response).to have_http_status(:not_found), "bookId: #{value.inspect}"
        end
      end
      expect(Post.count).to eq(0)
    end

    it "画面とログイン中の利用者が違えば 409 で、投稿は作らない" do
      other = create(:user)

      submit(headers: { "X-User-Id" => other.id.to_s })

      expect(response).to have_http_status(:conflict)
      expect(response.parsed_body["code"]).to eq("USER_CHANGED")
      expect(Post.count).to eq(0)
    end

    it "画面とログイン中の利用者が同じなら、投稿を作る", openapi: false do
      submit(headers: { "X-User-Id" => user.id.to_s })

      expect(response).to have_http_status(:created)
      expect(Post.sole.user).to eq(user)
    end

    it "投稿できないグループは 409" do
      submit(groupId: 1)

      expect(response).to have_http_status(:conflict)
      expect(response.parsed_body).to eq("code" => "NOT_GROUP_MEMBER", "message" => "このグループには投稿できません",
                                         "errors" => [])
      expect(Post.count).to eq(0)
    end

    it "入力の誤りは項目ごとの 422" do
      submit(type: "video", content: "あ" * 281, media: [ "tmp/1/a.webp" ])

      expect(response).to have_http_status(:unprocessable_content)
      expect(response.parsed_body["code"]).to eq("VALIDATION_ERROR")
      expect(response.parsed_body["errors"]).to contain_exactly(
        { "field" => "content", "message" => "280文字以内で入力してください" },
        { "field" => "type", "message" => "投稿の種類を選び直してください" },
        { "field" => "media", "message" => "画像・動画が見つかりません。選び直してください" }
      )
    end

    it "本文が文字でなくても 500 にせず 422", openapi: false do
      # 1つの例で同じ API を何回も呼ぶので、N+1 の見張り（Prosopite）は止める
      Prosopite.pause do
        [ 1, [ "a" ], { a: "b" }, nil ].each do |value|
          submit(content: value)

          expect(response).to have_http_status(:unprocessable_content), "content: #{value.inspect}"
          expect(response.parsed_body["errors"]).to eq([ { "field" => "content", "message" => "本文を入力してください" } ])
        end
      end
      expect(Post.count).to eq(0)
    end

    def event_params(**overrides)
      starts_at = 3.days.from_now.change(min: 0, sec: 0)
      { title: "読書会", startsAt: starts_at.iso8601, endsAt: (starts_at + 2.hours).iso8601, locationType: "online",
        onlineUrl: "https://example.com/meeting/secret-room", capacity: 6, deadlineAt: starts_at.iso8601 }
        .merge(overrides)
    end

    it "type: event でイベントを開くと、event の入った Post を返す。開催者にも URL は返さない" do
      submit(type: "event", event: event_params)

      expect(response).to have_http_status(:created)
      event = Event.sole
      expect(response.parsed_body).to include("type" => "event", "content" => "はじめての投稿")
      expect(response.parsed_body["event"]).to eq(
        "title" => "読書会", "startsAt" => event.starts_at.iso8601(3), "endsAt" => event.ends_at.iso8601(3),
        "deadlineAt" => event.deadline_at.iso8601(3), "locationType" => "online", "venue" => nil, "capacity" => 6,
        "participantCount" => 0, "waitingCount" => 0, "status" => "open", "myRole" => "host",
        "myWaitingNumber" => nil
      )
      expect(response.body).not_to include("secret-room")
      expect(event.online_url).to eq("https://example.com/meeting/secret-room")
    end

    it "イベントの誤りは event.startsAt の形の 422" do
      submit(type: "event", content: "", event: event_params(startsAt: "2027-01-10T14:00:00", onlineUrl: "http://a"))

      expect(response).to have_http_status(:unprocessable_content)
      expect(response.parsed_body["errors"]).to contain_exactly(
        { "field" => "content", "message" => "本文を入力してください" },
        { "field" => "event.startsAt", "message" => "開始日時を入力してください" },
        { "field" => "event.onlineUrl", "message" => "https:// で始まる URL を入力してください" }
      )
      expect([ Post.count, Event.count ]).to eq([ 0, 0 ])
    end

    it "ログインしていなければ 401" do
      cookies.delete("access_token")

      submit

      expect(response).to have_http_status(:unauthorized)
      expect(Post.count).to eq(0)
    end
  end
end

RSpec.describe "投稿の API：グループ指定", type: :request do
  include GroupPostsHelpers
  let(:user) { create(:user) }
  let(:group) { create(:group, :approval) }
  before { sign_in(user) }

  def submit(**attributes)
    post "/api/posts", params: { type: "normal", content: "本文", **attributes }, as: :json
  end

  %w[normal event].each do |type|
    it "#{type} の投稿を groupId で作り、Post を返す", openapi: (type == "normal" ? { description: "type: event でイベントを開くと、event の入った Post を返す（開催者にも URL は返さない）。groupId を送ると、参加中のグループの投稿になる" } : false) do
      create(:group_membership, group: group, user: user)
      input = event_input.transform_keys { |key| key.to_s.camelize(:lower) }
      submit(type: type, groupId: group.id, **(type == "event" ? { event: input } : {}))

      expect(response).to have_http_status(:created)
      expect(response.parsed_body.fetch("group")).to eq(group_option(group))
      expect(Post.sole.group_id).to eq(group.id)
    end
  end

  it "退会後の送り直しも 201 で前の投稿を返す", openapi: false do
    membership = create(:group_membership, group: group, user: user)
    Prosopite.pause do
      submit(groupId: group.id, requestKey: "b" * 32)
      expect(response).to have_http_status(:created)
      first = response.parsed_body
      membership.destroy!
      submit(groupId: group.id, requestKey: "b" * 32, bookId: 0, content: "")
      expect(response).to have_http_status(:created)
      expect(response.parsed_body).to eq(first)
    end
    expect(Post.count).to eq(1)
  end

  it "グループ不許可は決まった文言の 409 で、投稿もイベントも画像も作らない", openapi: false do
    submit(type: "event", groupId: group.id, content: "", event: {}, media: [ tmp_image_key(user) ])
    expect(response).to have_http_status(:conflict)
    expect(response.parsed_body).to eq("code" => "NOT_GROUP_MEMBER", "message" => "このグループには投稿できません", "errors" => [])
    expect([ Post.count, Event.count, PostMedium.count ]).to eq([ 0, 0, 0 ])
  end
end
