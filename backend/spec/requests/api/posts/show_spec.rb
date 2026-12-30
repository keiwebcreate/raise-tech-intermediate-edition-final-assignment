require "rails_helper"

RSpec.describe "保存した動画の詳細API", type: :request do
  let(:user) { create(:user) }

  it "動画を付けて保存した投稿の詳細でvideoとキーと閲覧URLを返す" do
    allow(PostVideo).to receive(:store)
    saved = PostCreator.call(user: user, attributes: { type: "normal", content: "動画", media: [ tmp_video_key(user) ] })
    sign_in(user)
    get "/api/posts/#{saved.id}"
    expect(response).to have_http_status(:ok)
    medium = saved.media.sole
    expect(response.parsed_body["media"]).to eq([ { "type" => "video", "key" => medium.s3_key,
                                                     "url" => MediaStorage.url(medium.s3_key) } ])
  end
end

# 投稿の詳細（post.md 4.3・7.2）
RSpec.describe "投稿の API：詳細", type: :request do
  let(:user) { create(:user) }

  before { sign_in(user) }

  describe "GET /api/posts/{id}" do
    it "自分の投稿は mine と canDelete が true" do
      mine = create(:post, user: user, book: create(:book), edited_at: Time.current)

      get "/api/posts/#{mine.id}"

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body).to include("id" => mine.id, "mine" => true, "canDelete" => true,
                                              "editedAt" => mine.edited_at.iso8601(3))
      expect(response.parsed_body["book"]).to include("id" => mine.book_id)
    end

    it "画像は並び順に、type・key・期限付き URL を返す", openapi: false do
      mine = create(:post, user: user)
      second = create(:post_medium, post: mine, position: 2)
      first = create(:post_medium, post: mine, position: 1)

      get "/api/posts/#{mine.id}"

      media = response.parsed_body["media"]
      expect(media.map { |item| item.values_at("type", "key") })
        .to eq([ [ "image", first.s3_key ], [ "image", second.s3_key ] ])
      expect(media.first["url"]).to include(first.s3_key, "X-Amz-Expires=3600")
    end

    it "他人の投稿は見えるが、mine と canDelete は false。メールアドレスは返さない" do
      other = create(:post)

      get "/api/posts/#{other.id}"

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body).to include("mine" => false, "canDelete" => false, "book" => nil, "editedAt" => nil)
      expect(response.body).not_to include(other.user.email)
    end

    it "author には、見ている自分から見たフォローの状態が入る" do
      author = create(:user, bio: "本が好き")
      create(:follow, follower: user, following: author)

      get "/api/posts/#{create(:post, user: author).id}"

      expect(response.parsed_body["author"]).to eq(
        "id" => author.id, "username" => author.username, "displayName" => author.display_name, "iconUrl" => nil,
        "isMe" => false, "following" => true, "followedBy" => false, "bio" => "本が好き"
      )
    end

    it "自分の投稿の author は isMe が true", openapi: false do
      get "/api/posts/#{create(:post, user: user).id}"

      expect(response.parsed_body["author"]).to include("isMe" => true, "following" => false, "followedBy" => false)
    end

    it "ない投稿は 404" do
      get "/api/posts/0"

      expect(response).to have_http_status(:not_found)
      expect(response.parsed_body).to eq("code" => "POST_NOT_FOUND", "message" => "この投稿は見つかりません",
                                         "errors" => [])
    end

    it "見せる相手（Post.visible_to）を通して探す", openapi: false do
      expect(Post).to receive(:visible_to).with(user).and_call_original

      get "/api/posts/#{create(:post).id}"
    end

    it "ログインしていなければ 401" do
      cookies.delete("access_token")

      get "/api/posts/#{create(:post).id}"

      expect(response).to have_http_status(:unauthorized)
    end
  end
end

RSpec.describe "投稿の API：グループ投稿の詳細", type: :request do
  include GroupPostsHelpers

  it "見られるグループの投稿の詳細を返す", openapi: { description: "投稿の詳細を返す。author には、見ている自分から見たフォローの状態が入る" } do
    user = create(:user)
    group = create(:group, :approval)
    create(:group_membership, group: group, user: user)
    target = create(:post, group: group)
    sign_in(user)

    get "/api/posts/#{target.id}"

    expect(response).to have_http_status(:ok)
    expect(response.parsed_body).to include("id" => target.id, "group" => group_option(group), "mine" => false)
  end
end
