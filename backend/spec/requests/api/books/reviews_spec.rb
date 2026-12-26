require "rails_helper"

# 本のページの「感想」タブ（book.md 5.7・8.2）
RSpec.describe "本の API：感想の一覧", type: :request do
  let(:user) { create(:user) }
  let(:book) { create(:book) }

  before { sign_in(user) }

  def reviews(params = {})
    get "/api/books/#{book.id}/reviews", params: params
  end

  def review_texts
    response.parsed_body["items"].map { |item| item["review"] }
  end

  describe "GET /api/books/{id}/reviews" do
    it "公開で感想のある記録を新しい順に返す" do
      first = create(:bookshelf_entry, book: book, status: "read", rating: 4, review: "先に書いた",
                                       updated_at: 2.days.ago)
      create(:bookshelf_entry, book: book, review: "あとで書いた", updated_at: 1.day.ago)
      create(:bookshelf_entry, book: book, review: nil)
      create(:bookshelf_entry, book: book, review: "他人の自分だけ", is_public: false)
      create(:bookshelf_entry, user: user, book: book, review: "自分の自分だけ", is_public: false)

      reviews

      expect(response).to have_http_status(:ok)
      expect(review_texts).to eq([ "あとで書いた", "先に書いた" ])
      item = response.parsed_body["items"].last
      expect(item).to include("rating" => 4, "review" => "先に書いた", "updatedAt" => first.updated_at.iso8601(3))
      expect(item["user"]).to eq("id" => first.user.id, "username" => first.user.username,
                                 "displayName" => "テスト太郎", "iconUrl" => nil)
    end

    it "続きがあれば nextCursor を返す" do
      create_list(:bookshelf_entry, 21, book: book, review: "感想")

      reviews

      expect(response.parsed_body["nextCursor"]).to be_present
    end

    it "20件ずつ返し、同じ時刻（マイクロ秒だけ違う）でも抜けや重なりがない", openapi: false do
      base = Time.utc(2026, 12, 1, 0, 0, 0)
      25.times do |i|
        create(:bookshelf_entry, book: book, review: "感想#{i}", updated_at: base + Rational(i, 1_000_000))
      end

      reviews
      first_page = review_texts
      cursor = response.parsed_body["nextCursor"]
      reviews(cursor: cursor)

      expect(first_page.size).to eq(20)
      expect(review_texts.size).to eq(5)
      expect(response.parsed_body["nextCursor"]).to be_nil
      expect(first_page + review_texts).to eq(24.downto(0).map { |i| "感想#{i}" })
    end

    it "ない本は 404" do
      get "/api/books/0/reviews"

      expect(response).to have_http_status(:not_found)
      expect(response.parsed_body["code"]).to eq("BOOK_NOT_FOUND")
    end

    it "読めない cursor は 400（ない本でも、先に 400）" do
      get "/api/books/0/reviews", params: { cursor: "%%%" }

      expect(response).to have_http_status(:bad_request)
    end

    it "ログインしていなければ 401" do
      cookies.delete("access_token")

      reviews

      expect(response).to have_http_status(:unauthorized)
    end
  end
end
