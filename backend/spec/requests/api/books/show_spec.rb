require "rails_helper"

# 本のページ（book.md 5.7・8.2）
RSpec.describe "本の API：本のページ", type: :request do
  let(:user) { create(:user) }
  let(:book) { create(:book, title: "夜のピクニック", authors: "恩田 陸", publisher: "新潮社", published_year: 2004) }

  before { sign_in(user) }

  describe "GET /api/books/{id}" do
    it "星の平均と状態ごとの人数は公開の記録だけで数え、自分の記録も返す" do
      create(:bookshelf_entry, book: book, status: "read", rating: 5)
      create(:bookshelf_entry, book: book, status: "read", rating: 4)
      create(:bookshelf_entry, book: book, status: "read", rating: 4)
      create(:bookshelf_entry, book: book, status: "reading")
      create(:bookshelf_entry, book: book, status: "want_to_read")
      create(:bookshelf_entry, book: book, status: "read", rating: 1, is_public: false)
      create(:bookshelf_entry, user: user, book: book, status: "read", rating: 1, review: "自分だけの感想", is_public: false)

      get "/api/books/#{book.id}"

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body).to include(
        "id" => book.id, "title" => "夜のピクニック", "source" => "manual",
        "ratingAverage" => 4.3, "ratingCount" => 3,
        "statusCounts" => { "read" => 3, "reading" => 1, "wantToRead" => 1 }
      )
      expect(response.parsed_body["myEntry"]).to include("status" => "read", "rating" => 1, "isPublic" => false,
                                                         "review" => "自分だけの感想")
      expect(response.parsed_body["myEntry"]["book"]["id"]).to eq(book.id)
    end

    it "記録がなければ、平均は null・人数は 0・myEntry は null" do
      get "/api/books/#{book.id}"

      expect(response.parsed_body).to include(
        "ratingAverage" => nil, "ratingCount" => 0,
        "statusCounts" => { "read" => 0, "reading" => 0, "wantToRead" => 0 }, "myEntry" => nil
      )
    end

    it "ない本は 404" do
      get "/api/books/0"

      expect(response).to have_http_status(:not_found)
      expect(response.parsed_body).to eq("code" => "BOOK_NOT_FOUND", "message" => "この本は見つかりません", "errors" => [])
    end

    it "大きすぎる数の id も 404", openapi: false do
      get "/api/books/99999999999999999999"

      expect(response).to have_http_status(:not_found)
    end

    it "数でない id は URL がないのと同じ 404", openapi: false do
      get "/api/books/#{book.id}abc"

      expect(response.parsed_body["code"]).to eq("NOT_FOUND")
    end

    it "ログインしていなければ 401" do
      cookies.delete("access_token")

      get "/api/books/#{book.id}"

      expect(response).to have_http_status(:unauthorized)
    end
  end
end
