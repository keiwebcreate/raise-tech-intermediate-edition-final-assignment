require "rails_helper"

RSpec.describe "認証の API：自分の情報", type: :request do
  let(:user) { create(:user, email: "taro@example.com", username: "taro", display_name: "山田太郎") }

  def me(token)
    get "/api/auth/me", headers: token ? cookie_header(access_token: token) : {}
  end

  describe "GET /api/auth/me" do
    it "200 と自分の情報を返す" do
      me(AccessToken.issue(user))

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body).to eq(
        "id" => user.id, "username" => "taro", "displayName" => "山田太郎", "iconUrl" => nil, "email" => "taro@example.com"
      )
    end

    it "ログインしていなければ 401" do
      me(nil)

      expect(response).to have_http_status(:unauthorized)
      expect(response.parsed_body["code"]).to eq("UNAUTHENTICATED")
    end

    it "期限切れ・いないユーザー・でたらめなトークンは 401", openapi: false do
      expired = AccessToken.issue(user)
      travel 16.minutes
      me(expired)
      expect(response).to have_http_status(:unauthorized)

      token = AccessToken.issue(user)
      user.destroy!
      me(token)
      expect(response).to have_http_status(:unauthorized)

      me("abc")
      expect(response).to have_http_status(:unauthorized)
    end
  end
end
