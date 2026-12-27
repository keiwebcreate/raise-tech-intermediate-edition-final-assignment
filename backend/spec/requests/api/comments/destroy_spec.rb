require "rails_helper"

# コメントを消す（comment.md 4.4・7章）
RSpec.describe "コメントの API：削除", type: :request do
  let(:user) { create(:user) }
  let!(:mine) { create(:comment, user: user) }

  before { sign_in(user) }

  describe "DELETE /api/comments/{id}" do
    it "204 で、下の返信も消える" do
      create(:comment, parent_comment: create(:comment, parent_comment: mine))

      delete "/api/comments/#{mine.id}"

      expect(response).to have_http_status(:no_content)
      expect(Comment.count).to eq(0)
    end

    it "他人のコメントは 404 で、消えない。投稿した人でも同じ" do
      others = create(:comment, post: create(:post, user: user))

      delete "/api/comments/#{others.id}"

      expect(response).to have_http_status(:not_found)
      expect(response.parsed_body).to eq("code" => "COMMENT_NOT_FOUND", "message" => "このコメントは見つかりません",
                                         "errors" => [])
      expect(Comment.exists?(others.id)).to be(true)
    end

    it "問い合わせで id を上書きしても、URL のコメントだけを消す", openapi: false do
      another = create(:comment, user: user)

      delete "/api/comments/#{mine.id}?Id[]=#{another.id}"

      expect(Comment.ids).to eq([ another.id ])
    end

    it "ログインしていなければ 401" do
      cookies.delete("access_token")

      delete "/api/comments/#{mine.id}"

      expect(response).to have_http_status(:unauthorized)
      expect(Comment.count).to eq(1)
    end
  end
end
