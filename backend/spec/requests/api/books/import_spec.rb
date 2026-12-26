require "rails_helper"

# NDL の本の取り込み（book.md 8.1）
RSpec.describe "本の API：取り込み", :memory_cache, type: :request do
  let(:user) { create(:user) }

  before { sign_in(user) }

  # 検索して、1件ずつのキャッシュを作る
  def search
    stub_ndl
    get "/api/books/search", params: { q: "愚かな薔薇" }
  end

  def import(params)
    post "/api/books/import", params: params, as: :json
  end

  describe "POST /api/books/import" do
    it "検索でとっておいた答えから本を作って 201（画面の題名は使わない）" do
      search

      import(ndlId: "033816429", title: "書き換えた題名")

      expect(response).to have_http_status(:created)
      expect(response.parsed_body).to eq(
        "id" => Book.sole.id, "title" => "愚かな薔薇 上", "authors" => "恩田 陸", "publisher" => "徳間書店",
        "publishedYear" => 2024, "isbn13" => "9784198949792", "source" => "ndl"
      )
    end

    it "もう取り込んであれば 200" do
      search
      import(ndlId: "033816429")

      import(ndlId: "033816429")

      expect(response).to have_http_status(:ok)
      expect(Book.count).to eq(1)
    end

    it "同じ ISBN の手入力の本があれば、それを 200 で返す", openapi: false do
      book = create(:book, isbn13: "9784198949792")
      search

      import(ndlId: "033816429")

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body["id"]).to eq(book.id)
    end

    it "取り込み済みの本は、キャッシュが切れていても 200（NDL は呼ばない）", openapi: false do
      book = create(:book, source: "ndl", ndl_id: "033816429")

      import(ndlId: "033816429")

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body["id"]).to eq(book.id)
    end

    it "検索から1時間たっていると 409" do
      search
      travel 61.minutes
      sign_in(user) # 時刻を進めると、ログインのトークン（15分）も切れる

      import(ndlId: "033816429")

      expect(response).to have_http_status(:conflict)
      expect(response.parsed_body).to eq("code" => "BOOK_CANDIDATE_EXPIRED",
                                         "message" => "本の情報の期限が切れました。もう一度検索してください", "errors" => [])
    end

    it "ndlId がなければ 422" do
      import({})

      expect(response).to have_http_status(:unprocessable_content)
      expect(response.parsed_body["errors"]).to eq([ { "field" => "ndlId", "message" => "本を選び直してください" } ])
    end

    it "ログインしていなければ 401" do
      cookies.delete("access_token")

      import(ndlId: "033816429")

      expect(response).to have_http_status(:unauthorized)
    end
  end
end
