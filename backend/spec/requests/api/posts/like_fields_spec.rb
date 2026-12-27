require "rails_helper"

# Post を返す API はすべて、likeCount と liked（見ている人がいいねしたか）を返す（like.md 4.2、detailed-design.md 3.3）
RSpec.describe "投稿の API：いいねの数と状態", type: :request, openapi: false do
  let(:user) { create(:user) }
  let(:book) { create(:book) }
  # 自分がいいねした投稿（全部で2件）と、ほかの人だけがいいねした投稿（1件）
  let!(:liked) { create(:post, user: user, book: book, content: "いいね済み", created_at: 1.day.ago) }
  let!(:not_liked) { create(:post, book: book, content: "まだ", created_at: 2.days.ago) }

  before do
    sign_in(user)
    create(:post_like, post: liked, user: user)
    create(:post_like, post: liked)
    create(:post_like, post: not_liked)
  end

  def likes_of(posts)
    posts.map { |post| post.values_at("content", "likeCount", "liked") }
  end

  let(:expected) { [ [ "いいね済み", 2, true ], [ "まだ", 1, false ] ] }

  it "タイムライン" do
    get "/api/timeline"

    expect(likes_of(response.parsed_body["items"].map { |item| item["post"] })).to eq(expected)
  end

  it "本のページの「投稿」" do
    get "/api/books/#{book.id}/posts"

    expect(likes_of(response.parsed_body["items"])).to eq(expected)
  end

  it "投稿の詳細" do
    get "/api/posts/#{not_liked.id}"

    expect(response.parsed_body).to include("likeCount" => 1, "liked" => false)
  end

  it "投稿を直した返事" do
    patch "/api/posts/#{liked.id}", params: { content: "直した" }, as: :json

    expect(response.parsed_body).to include("likeCount" => 2, "liked" => true)
  end

  it "投稿を作った返事" do
    post "/api/posts", params: { type: "normal", content: "新しい" }, as: :json

    expect(response.parsed_body).to include("likeCount" => 0, "liked" => false)
  end
end
