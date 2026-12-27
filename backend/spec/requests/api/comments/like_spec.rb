require "rails_helper"

# コメント・返信のいいね・取り消し（like.md 4.4・7章）
RSpec.describe "コメントの API：いいね", type: :request do
  # 1つの例で同じ API を何回も呼ぶので、N+1 の見張りは呼ぶ所だけ止める
  def repeat
    Prosopite.pause { yield }
  end

  let(:user) { create(:user) }
  let!(:target) { create(:comment) }
  let!(:reply) { create(:comment, parent_comment: target) }

  before { sign_in(user) }

  describe "PUT /api/comments/{id}/like" do
    it "いいねして、ほかの人の分も入った数を返す" do
      create(:comment_like, comment: target)
      create(:comment_like)

      put "/api/comments/#{target.id}/like"

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body).to eq("liked" => true, "likeCount" => 2)
      expect(CommentLike.exists?(comment: target, user: user)).to be(true)
    end

    it "返信にもいいねできて、2回呼んでも数は同じ", openapi: false do
      repeat { 2.times { put "/api/comments/#{reply.id}/like" } }

      expect(response.parsed_body).to eq("liked" => true, "likeCount" => 1)
    end

    it "問い合わせで id を上書きしようとしても、ほかのコメントの数は混ざらない", openapi: false do
      other = create(:comment)
      create_list(:comment_like, 2, comment: other)

      repeat do
        put "/api/comments/#{target.id}/like?id=#{target.id}&Id[]=#{target.id}&Id[]=#{other.id}"
        expect(response.parsed_body).to eq("liked" => true, "likeCount" => 1)

        delete "/api/comments/#{target.id}/like?id=#{target.id}&Id[]=#{target.id}&Id[]=#{other.id}"
        expect(response.parsed_body).to eq("liked" => false, "likeCount" => 0)
      end
    end

    it "ないコメントは 404" do
      put "/api/comments/0/like"

      expect(response).to have_http_status(:not_found)
      expect(response.parsed_body).to eq("code" => "COMMENT_NOT_FOUND", "message" => "このコメントは見つかりません",
                                         "errors" => [])
    end

    it "数字でない id は 404", openapi: false do
      put "/api/comments/#{target.id}abc/like"

      expect(response).to have_http_status(:not_found)
      expect(CommentLike.count).to eq(0)
    end

    it "ログインしていなければ 401" do
      cookies.delete("access_token")

      put "/api/comments/#{target.id}/like"

      expect(response).to have_http_status(:unauthorized)
      expect(CommentLike.count).to eq(0)
    end
  end

  describe "DELETE /api/comments/{id}/like" do
    it "いいねを取り消して、残りの数を返す" do
      create(:comment_like, comment: target, user: user)
      create(:comment_like, comment: target)

      delete "/api/comments/#{target.id}/like"

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body).to eq("liked" => false, "likeCount" => 1)
    end

    it "返信で、いいねしていなくても 200", openapi: false do
      delete "/api/comments/#{reply.id}/like"

      expect(response.parsed_body).to eq("liked" => false, "likeCount" => 0)
    end

    it "ないコメントは 404" do
      delete "/api/comments/0/like"

      expect(response).to have_http_status(:not_found)
      expect(response.parsed_body["code"]).to eq("COMMENT_NOT_FOUND")
    end

    it "ログインしていなければ 401" do
      create(:comment_like, comment: target, user: user)
      cookies.delete("access_token")

      delete "/api/comments/#{target.id}/like"

      expect(response).to have_http_status(:unauthorized)
      expect(CommentLike.count).to eq(1)
    end
  end
end
