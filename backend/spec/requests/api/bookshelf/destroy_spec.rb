require "rails_helper"

# 本棚から外す（book.md 5.4・8.3）
RSpec.describe "本棚の API：外す", type: :request do
  let(:user) { create(:user) }
  let(:book) { create(:book) }

  before { sign_in(user) }

  describe "DELETE /api/bookshelf/{本ID}" do
    it "自分の記録を消して 204（本は残る）" do
      create(:bookshelf_entry, user: user, book: book)

      delete "/api/bookshelf/#{book.id}"

      expect(response).to have_http_status(:no_content)
      expect(BookshelfEntry.count).to eq(0)
      expect(Book.exists?(book.id)).to be(true)
    end

    it "自分の記録がなければ、他人の記録があっても 404（他人のは消えない）" do
      other = create(:bookshelf_entry, book: book)

      delete "/api/bookshelf/#{book.id}"

      expect(response).to have_http_status(:not_found)
      expect(response.parsed_body).to eq("code" => "BOOKSHELF_ENTRY_NOT_FOUND",
                                         "message" => "この記録は見つかりません", "errors" => [])
      expect(BookshelfEntry.exists?(other.id)).to be(true)
    end

    it "ない本でも BOOKSHELF_ENTRY_NOT_FOUND", openapi: false do
      delete "/api/bookshelf/0"

      expect(response.parsed_body["code"]).to eq("BOOKSHELF_ENTRY_NOT_FOUND")
    end

    it "ログインしていなければ 401" do
      cookies.delete("access_token")

      delete "/api/bookshelf/#{book.id}"

      expect(response).to have_http_status(:unauthorized)
    end
  end
end
