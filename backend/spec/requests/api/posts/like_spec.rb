require "rails_helper"

# 投稿のいいね・取り消し（like.md 4.1・7章）
RSpec.describe "投稿の API：いいね", type: :request do
  # 1つの例で同じ API を何回も呼ぶので、N+1 の見張りは呼ぶ所だけ止める
  def repeat
    Prosopite.pause { yield }
  end

  let(:user) { create(:user) }
  let!(:target) { create(:post) }

  before { sign_in(user) }

  describe "PUT /api/posts/{id}/like" do
    it "いいねして、ほかの人の分も入った数を返す" do
      create(:post_like, post: target)
      create(:post_like)

      put "/api/posts/#{target.id}/like"

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body).to eq("liked" => true, "likeCount" => 2)
      expect(PostLike.exists?(post: target, user: user)).to be(true)
    end

    it "2回呼んでも数は同じ", openapi: false do
      repeat { 2.times { put "/api/posts/#{target.id}/like" } }

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body).to eq("liked" => true, "likeCount" => 1)
    end

    it "問い合わせで id を上書きしようとしても、ほかの投稿の数は混ざらない", openapi: false do
      other = create(:post)
      create_list(:post_like, 2, post: other)

      repeat do
        put "/api/posts/#{target.id}/like?id=#{target.id}&Id[]=#{target.id}&Id[]=#{other.id}"
        expect(response.parsed_body).to eq("liked" => true, "likeCount" => 1)

        delete "/api/posts/#{target.id}/like?id=#{target.id}&Id[]=#{target.id}&Id[]=#{other.id}"
        expect(response.parsed_body).to eq("liked" => false, "likeCount" => 0)
      end
    end

    it "自分の投稿にもいいねできる", openapi: false do
      put "/api/posts/#{create(:post, user: user).id}/like"

      expect(response.parsed_body).to eq("liked" => true, "likeCount" => 1)
    end

    it "ない投稿は 404" do
      put "/api/posts/0/like"

      expect(response).to have_http_status(:not_found)
      expect(response.parsed_body).to eq("code" => "POST_NOT_FOUND", "message" => "この投稿は見つかりません",
                                         "errors" => [])
    end

    it "数字でない id は 404", openapi: false do
      put "/api/posts/#{target.id}abc/like"

      expect(response).to have_http_status(:not_found)
      expect(PostLike.count).to eq(0)
    end

    it "ログインしていなければ 401" do
      cookies.delete("access_token")

      put "/api/posts/#{target.id}/like"

      expect(response).to have_http_status(:unauthorized)
      expect(PostLike.count).to eq(0)
    end
  end

  describe "DELETE /api/posts/{id}/like" do
    it "いいねを取り消して、残りの数を返す" do
      create(:post_like, post: target, user: user)
      create(:post_like, post: target)

      delete "/api/posts/#{target.id}/like"

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body).to eq("liked" => false, "likeCount" => 1)
    end

    it "いいねしていなくても 200", openapi: false do
      delete "/api/posts/#{target.id}/like"

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body).to eq("liked" => false, "likeCount" => 0)
    end

    it "ない投稿は 404" do
      delete "/api/posts/0/like"

      expect(response).to have_http_status(:not_found)
      expect(response.parsed_body["code"]).to eq("POST_NOT_FOUND")
    end

    it "ログインしていなければ 401" do
      create(:post_like, post: target, user: user)
      cookies.delete("access_token")

      delete "/api/posts/#{target.id}/like"

      expect(response).to have_http_status(:unauthorized)
      expect(PostLike.count).to eq(1)
    end
  end
end
