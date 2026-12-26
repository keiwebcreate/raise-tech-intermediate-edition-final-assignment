require "rails_helper"

# 本を探す（book.md 8.1）。本物の NDL は呼ばない
RSpec.describe "本の API：検索", :memory_cache, type: :request do
  let(:user) { create(:user) }

  before { sign_in(user) }

  describe "GET /api/books/search" do
    it "本の候補と続きの目印を返し、取り込み済みの本には bookId と自分の状態を付ける" do
      stub_ndl
      book = create(:book, isbn13: "9784198949792")
      create(:bookshelf_entry, user: user, book: book, status: "read")

      get "/api/books/search", params: { q: "愚かな薔薇" }

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body["nextCursor"]).to be_nil
      expect(response.parsed_body["items"].first).to eq(
        "ndlId" => "033816429", "isbn13" => "9784198949792", "title" => "愚かな薔薇 上", "authors" => "恩田 陸",
        "publisher" => "徳間書店", "publishedYear" => 2024, "bookId" => book.id, "myStatus" => "read"
      )
      expect(response.parsed_body["items"].second).to include("bookId" => nil, "myStatus" => nil)
    end

    it "総件数が残っていれば、次の目印を返す" do
      stub_ndl(name: "search_authors")

      get "/api/books/search", params: { q: "本" }

      expect(response.parsed_body["nextCursor"]).to be_present
    end

    it "言葉が空なら 422" do
      get "/api/books/search", params: { q: "" }

      expect(response).to have_http_status(:unprocessable_content)
      expect(response.parsed_body["errors"]).to eq([ { "field" => "q", "message" => "検索する言葉は100文字以内で入力してください" } ])
    end

    it "NDL が止まっていると 503" do
      stub_ndl(status: 500)

      get "/api/books/search", params: { q: "愚かな薔薇" }

      expect(response).to have_http_status(:service_unavailable)
      expect(response.parsed_body).to eq("code" => "BOOK_SEARCH_UNAVAILABLE",
                                         "message" => "今は本を探せません。時間をおいて再度お試しください", "errors" => [])
    end

    it "読めない cursor は 400" do
      get "/api/books/search", params: { q: "a", cursor: "%%%" }

      expect(response).to have_http_status(:bad_request)
    end

    it "知らない by は 400", openapi: false do
      get "/api/books/search", params: { q: "a", by: "publisher" }

      expect(response).to have_http_status(:bad_request)
    end

    it "q が配列なら 400", openapi: false do
      get "/api/books/search", params: { q: [ "a" ] }

      expect(response).to have_http_status(:bad_request)
    end

    it "ログインしていなければ 401" do
      cookies.delete("access_token")

      get "/api/books/search", params: { q: "a" }

      expect(response).to have_http_status(:unauthorized)
    end
  end
end
