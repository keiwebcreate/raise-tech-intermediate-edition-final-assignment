require "rails_helper"

RSpec.describe "記事の一覧 book（#120）", type: :request, openapi: false do
  include_examples "記事カードの一覧（PR A）", :book
end

# 本のページの「投稿」タブ（book.md 5.7・8.2）
RSpec.describe "本の API：投稿の一覧", type: :request do
  let(:user) { create(:user) }
  let(:book) { create(:book) }

  before { sign_in(user) }

  def book_posts(params = {})
    get "/api/books/#{book.id}/posts", params: params
  end

  def contents
    response.parsed_body["items"].map { |item| item["content"] }
  end

  describe "GET /api/books/{id}/posts" do
    it "この本が付いた投稿だけを新しい順に返す（items は Post）" do
      create(:post, user: user, book: book, content: "古い", created_at: 2.days.ago)
      create(:post, book: book, content: "新しい", created_at: 1.day.ago, edited_at: Time.current)
      create(:post, book: create(:book), content: "別の本")
      create(:post, content: "本なし")

      book_posts

      expect(response).to have_http_status(:ok)
      expect(contents).to eq([ "新しい", "古い" ])
      expect(response.parsed_body["nextCursor"]).to be_nil
      expect(response.parsed_body["items"].last).to include("mine" => true, "type" => "normal")
    end

    # 投稿ごとに画像を1件ずつ読むと、Prosopite が失敗にする
    it "画像の付いた投稿がいくつあっても、まとめて読む", openapi: false do
      media = 2.times.map do |i|
        create(:post_medium, post: create(:post, book: book, created_at: i.minutes.ago))
      end

      book_posts

      expect(response.parsed_body["items"].map { |item| item["media"].map { |m| m["key"] } })
        .to eq(media.map { |medium| [ medium.s3_key ] })
    end

    it "21件あれば nextCursor を返し、続きを読める" do
      author = create(:user)
      21.times { |i| create(:post, user: author, book: book, content: "投稿#{i}", created_at: i.minutes.ago) }

      book_posts
      book_posts(cursor: response.parsed_body["nextCursor"])

      expect(contents).to eq([ "投稿20" ])
    end

    it "ない本は 404" do
      get "/api/books/0/posts"

      expect(response).to have_http_status(:not_found)
      expect(response.parsed_body["code"]).to eq("BOOK_NOT_FOUND")
    end

    it "読めない cursor は 400（ない本でも、先に 400）" do
      get "/api/books/0/posts", params: { cursor: "%%%" }

      expect(response).to have_http_status(:bad_request)
    end

    it "ログインしていなければ 401" do
      cookies.delete("access_token")

      book_posts

      expect(response).to have_http_status(:unauthorized)
    end
  end
end
