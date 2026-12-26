require "rails_helper"

# 本棚に入れる・記録を変える（book.md 8.3）
RSpec.describe "本棚の API：保存", type: :request do
  let(:user) { create(:user) }
  let(:book) { create(:book) }

  before { sign_in(user) }

  def save(book_id = book.id, **params)
    put "/api/bookshelf/#{book_id}", params: { status: "read", isPublic: true }.merge(params), as: :json
  end

  describe "PUT /api/bookshelf/{本ID}" do
    it "本棚に入れて 200 で記録を返す" do
      save(rating: 5, review: "とてもよかった")

      expect(response).to have_http_status(:ok)
      entry = BookshelfEntry.sole
      expect(response.parsed_body).to include(
        "id" => entry.id, "status" => "read", "rating" => 5, "review" => "とてもよかった", "isPublic" => true,
        "coverUrl" => nil, "finishedAt" => entry.finished_at.iso8601(3),
        "createdAt" => entry.created_at.iso8601(3), "updatedAt" => entry.updated_at.iso8601(3)
      )
      expect(response.parsed_body["book"]).to include("id" => book.id, "title" => book.title)
    end

    it "もう本棚にある本は、同じ記録を変える" do
      save(status: "reading")

      save(status: "read", rating: 3)

      expect(response).to have_http_status(:ok)
      expect(BookshelfEntry.count).to eq(1)
      expect(BookshelfEntry.sole).to have_attributes(status: "read", rating: 3)
    end

    it "入力の誤りは項目ごとの 422" do
      save(status: "finished", rating: 6, review: "あ" * 1001, isPublic: nil)

      expect(response).to have_http_status(:unprocessable_content)
      expect(response.parsed_body["errors"]).to contain_exactly(
        { "field" => "status", "message" => "状態を選んでください" },
        { "field" => "rating", "message" => "星は1〜5で選んでください" },
        { "field" => "review", "message" => "感想は1000文字以内で入力してください" },
        { "field" => "isPublic", "message" => "公開か自分だけかを選んでください" }
      )
    end

    it "読了でない本に星を送ると 422", openapi: false do
      save(status: "reading", rating: 4)

      expect(response).to have_http_status(:unprocessable_content)
      expect(response.parsed_body["errors"]).to eq([ { "field" => "rating", "message" => "星は読了の本だけに付けられます" } ])
    end

    it "isPublic がなければ 422（勝手に公開にしない）", openapi: false do
      put "/api/bookshelf/#{book.id}", params: { status: "read" }, as: :json

      expect(response).to have_http_status(:unprocessable_content)
      expect(BookshelfEntry.count).to eq(0)
    end

    it "他人の記録があっても、自分の記録を作る（他人のは変わらない）", openapi: false do
      other = create(:bookshelf_entry, book: book, status: "read", review: "他人の感想", is_public: false)

      save(review: "自分の感想")

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body["review"]).to eq("自分の感想")
      expect(other.reload).to have_attributes(review: "他人の感想", is_public: false)
    end

    it "ない本は 404（入力の誤りより先）" do
      save(0, status: "finished")

      expect(response).to have_http_status(:not_found)
      expect(response.parsed_body["code"]).to eq("BOOK_NOT_FOUND")
    end

    it "ログインしていなければ 401" do
      cookies.delete("access_token")

      save

      expect(response).to have_http_status(:unauthorized)
    end
  end
end
