require "rails_helper"

# Post を返す API はすべて、commentCount（投稿に直接付いたコメントの数）を返す（comment.md 4.3、detailed-design.md 3.3）
RSpec.describe "投稿の API：コメントの数", type: :request, openapi: false do
  let(:user) { create(:user) }
  let(:book) { create(:book) }
  # コメントが2件（返信は1件で数えない）の投稿と、1件の投稿
  let!(:busy) { create(:post, user: user, book: book, content: "にぎやか", created_at: 1.day.ago) }
  let!(:quiet) { create(:post, book: book, content: "しずか", created_at: 2.days.ago) }

  before do
    sign_in(user)
    top = create(:comment, post: busy)
    create(:comment, parent_comment: top)
    create(:comment, post: busy)
    create(:comment, post: quiet)
  end

  def counts_of(posts)
    posts.map { |post| post.values_at("content", "commentCount") }
  end

  let(:expected) { [ [ "にぎやか", 2 ], [ "しずか", 1 ] ] }

  it "タイムライン" do
    get "/api/timeline"

    expect(counts_of(response.parsed_body["items"].map { |item| item["post"] })).to eq(expected)
  end

  it "本のページの「投稿」" do
    get "/api/books/#{book.id}/posts"

    expect(counts_of(response.parsed_body["items"])).to eq(expected)
  end

  it "投稿の詳細" do
    get "/api/posts/#{quiet.id}"

    expect(response.parsed_body).to include("commentCount" => 1)
  end

  it "投稿を直した返事" do
    patch "/api/posts/#{busy.id}", params: { content: "直した" }, as: :json

    expect(response.parsed_body).to include("commentCount" => 2)
  end

  it "投稿を作った返事" do
    post "/api/posts", params: { type: "normal", content: "新しい" }, as: :json

    expect(response.parsed_body).to include("commentCount" => 0)
  end
end
