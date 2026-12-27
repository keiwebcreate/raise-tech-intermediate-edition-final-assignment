require "rails_helper"

# フォローする・やめる（profile.md 4.1・7.2）
RSpec.describe "ユーザーの API：フォロー", type: :request do
  # 1つの例で同じ API を何回も呼ぶので、N+1 の見張りは呼ぶ所だけ止める
  def repeat
    Prosopite.pause { yield }
  end

  let(:user) { create(:user, username: "myself") }
  let!(:taro) { create(:user, username: "taro") }

  before { sign_in(user) }

  describe "PUT /api/users/{username}/follow" do
    it "フォローして、相手のフォロワー数を返す" do
      create(:follow, following: taro)

      put "/api/users/taro/follow"

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body).to eq("following" => true, "followerCount" => 2)
      expect(Follow.exists?(follower: user, following: taro)).to be(true)
    end

    it "2回呼んでも数は同じ", openapi: false do
      repeat { 2.times { put "/api/users/taro/follow" } }

      expect(response.parsed_body).to eq("following" => true, "followerCount" => 1)
    end

    it "大文字の URL でも同じ人", openapi: false do
      put "/api/users/TARO/follow"

      expect(Follow.exists?(follower: user, following: taro)).to be(true)
    end

    it "自分は 422（me でも同じ）" do
      repeat do
        %w[myself me].each do |name|
          put "/api/users/#{name}/follow"

          expect(response).to have_http_status(:unprocessable_content)
          expect(response.parsed_body).to eq("code" => "CANNOT_FOLLOW_SELF",
                                             "message" => "自分自身はフォローできません", "errors" => [])
        end
      end
      expect(Follow.count).to eq(0)
    end

    it "いない人は 404" do
      put "/api/users/nobody/follow"

      expect(response).to have_http_status(:not_found)
      expect(response.parsed_body["code"]).to eq("USER_NOT_FOUND")
    end

    it "ログインしていなければ 401" do
      cookies.delete("access_token")

      put "/api/users/taro/follow"

      expect(response).to have_http_status(:unauthorized)
    end
  end

  describe "DELETE /api/users/{username}/follow" do
    it "フォローをやめて、相手のフォロワー数を返す" do
      create(:follow, follower: user, following: taro)
      create(:follow, following: taro)

      delete "/api/users/taro/follow"

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body).to eq("following" => false, "followerCount" => 1)
    end

    it "フォローしていなくても 200。自分自身でも 200", openapi: false do
      repeat do
        %w[taro myself].each do |name|
          delete "/api/users/#{name}/follow"

          expect(response).to have_http_status(:ok)
          expect(response.parsed_body).to eq("following" => false, "followerCount" => 0)
        end
      end
    end

    it "いない人は 404" do
      delete "/api/users/nobody/follow"

      expect(response).to have_http_status(:not_found)
      expect(response.parsed_body["code"]).to eq("USER_NOT_FOUND")
    end

    it "ログインしていなければ 401" do
      cookies.delete("access_token")

      delete "/api/users/taro/follow"

      expect(response).to have_http_status(:unauthorized)
    end
  end
end
