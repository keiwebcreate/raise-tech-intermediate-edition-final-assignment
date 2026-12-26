require "rails_helper"

# 本を手で入れる（book.md 4.3・8.1）
RSpec.describe "本の API：手入力", type: :request do
  let(:user) { create(:user) }

  before { sign_in(user) }

  def create_book(params)
    post "/api/books", params: params, as: :json
  end

  describe "POST /api/books" do
    it "手入力の本を作って 201" do
      create_book(title: "　手で入れた本 ", authors: "山田 太郎", publisher: "出版社", publishedYear: 2020,
                  isbn: "978-4-19-894979-2")

      expect(response).to have_http_status(:created)
      expect(response.parsed_body).to eq(
        "id" => Book.sole.id, "title" => "手で入れた本", "authors" => "山田 太郎", "publisher" => "出版社",
        "publishedYear" => 2020, "isbn13" => "9784198949792", "source" => "manual"
      )
    end

    it "同じ ISBN の本があれば 200 でその本（作らない）" do
      book = create(:book, isbn13: "9784198949792")

      create_book(title: "別の題名", isbn: "4198949794")

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body["id"]).to eq(book.id)
      expect(Book.count).to eq(1)
    end

    it "入力の誤りは項目ごとの 422" do
      create_book(title: "", publishedYear: 999, isbn: "123")

      expect(response).to have_http_status(:unprocessable_content)
      expect(response.parsed_body["errors"]).to contain_exactly(
        { "field" => "title", "message" => "題名を入力してください" },
        { "field" => "publishedYear", "message" => "出版年を正しく入力してください" },
        { "field" => "isbn", "message" => "ISBN を正しく入力してください" }
      )
    end

    it "source や ndlId は送っても使わない", openapi: false do
      create_book(title: "本", source: "ndl", ndlId: "1")

      expect(response).to have_http_status(:created)
      expect(Book.sole).to have_attributes(source: "manual", ndl_id: nil)
    end

    it "題名が配列なら、ないのと同じで 422", openapi: false do
      create_book(title: [ "a" ])

      expect(response).to have_http_status(:unprocessable_content)
    end

    it "ログインしていなければ 401" do
      cookies.delete("access_token")

      create_book(title: "本")

      expect(response).to have_http_status(:unauthorized)
    end
  end
end
