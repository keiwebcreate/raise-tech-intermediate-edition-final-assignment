require "rails_helper"

# プロフィールの「投稿」タブ（profile.md 3.1・7.1）
RSpec.describe "ユーザーの API：その人の投稿", type: :request do
  let(:user) { create(:user, username: "myself") }
  let(:taro) { create(:user, username: "taro", display_name: "山田太郎") }
  let(:base) { Time.utc(2026, 12, 1, 0, 0, 0) }

  before { sign_in(user) }

  def items
    response.parsed_body["items"]
  end

  def contents
    items.map { |item| item.dig("post", "content") }
  end

  it "その人の投稿だけを新しい順に返す。本・画像・いいね・コメントの数と、見ている人から見た値が入る" do
    older = create(:post, user: taro, content: "古い", created_at: base, book: create(:book))
    newer = create(:post, user: taro, content: "新しい", created_at: base + 1, book: create(:book))
    create(:post_medium, post: older)
    create(:post_medium, post: newer)
    create(:post_like, post: older, user: user)
    create(:post_like, post: newer)
    create(:post_like, post: newer)
    create(:comment, post: newer)
    create(:post, user: user, content: "自分の投稿")
    create(:post, content: "ほかの人の投稿")

    get "/api/users/taro/posts"

    expect(response).to have_http_status(:ok)
    expect(response.parsed_body.keys).to contain_exactly("items", "nextCursor")
    expect(response.parsed_body["nextCursor"]).to be_nil
    expect(contents).to eq([ "新しい", "古い" ])
    expect(items.map { |item| item["kind"] }).to eq([ "post", "post" ])
    expect(items.map { |item| item["post"].slice("mine", "canDelete", "likeCount", "liked", "commentCount") }).to eq(
      [ { "mine" => false, "canDelete" => false, "likeCount" => 2, "liked" => false, "commentCount" => 1 },
        { "mine" => false, "canDelete" => false, "likeCount" => 1, "liked" => true, "commentCount" => 0 } ]
    )
    expect(items.first.dig("post", "author", "username")).to eq("taro")
    expect(items.first.dig("post", "book", "title")).to eq(newer.book.title)
    expect(items.first.dig("post", "media").size).to eq(1)
    expect(response.body).not_to include("@example.com")
  end

  it "20件ずつで、nextCursor で続きを読める", openapi: false do
    25.times { |i| create(:post, user: taro, content: "投稿#{i}", created_at: base + i) }

    Prosopite.pause do
      get "/api/users/taro/posts"
      first = contents
      get "/api/users/taro/posts", params: { cursor: response.parsed_body["nextCursor"] }

      expect(first + contents).to eq(24.downto(0).map { |i| "投稿#{i}" })
      expect(first.size).to eq(20)
      expect(response.parsed_body["nextCursor"]).to be_nil
    end
  end

  it "me は自分の投稿", openapi: false do
    create(:post, user: user, content: "自分の投稿")

    get "/api/users/me/posts"

    expect(contents).to eq([ "自分の投稿" ])
    expect(items.first.dig("post", "mine")).to be(true)
  end

  it "大文字の URL でも同じ人", openapi: false do
    create(:post, user: taro, content: "太郎の投稿")

    get "/api/users/TARO/posts"

    expect(contents).to eq([ "太郎の投稿" ])
  end

  # 問い合わせに同じ名前のキーを足しても、探した人の投稿だけを返す
  it "問い合わせの Username で上書きしても、見つけた人の投稿だけ", openapi: false do
    create(:post, user: taro, content: "太郎の投稿")

    get "/api/users/myself/posts?username=myself&Username=taro"

    expect(contents).to eq([ "太郎の投稿" ])
    expect(items.first.dig("post", "author", "username")).to eq("taro")
  end

  it "投稿がなければ空", openapi: false do
    taro

    get "/api/users/taro/posts"

    expect(response.parsed_body).to eq("items" => [], "nextCursor" => nil)
  end

  it "いない人は 404" do
    get "/api/users/nobody/posts"

    expect(response).to have_http_status(:not_found)
    expect(response.parsed_body["code"]).to eq("USER_NOT_FOUND")
  end

  it "読めない目印は、いない人でも先に 400", openapi: false do
    get "/api/users/nobody/posts", params: { cursor: "bad" }

    expect(response).to have_http_status(:bad_request)
  end

  it "ログインしていなければ 401" do
    cookies.delete("access_token")

    get "/api/users/taro/posts"

    expect(response).to have_http_status(:unauthorized)
  end
end
