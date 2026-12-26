require "rails_helper"

RSpec.describe "認証の API：ログアウト", type: :request do
  let(:user) { create(:user) }

  def logout(**values)
    post "/api/auth/logout", headers: values.any? ? cookie_header(**values) : {}
  end

  def revoked?(raw)
    RefreshToken.find_by!(token_hash: Digest::SHA256.hexdigest(raw)).revoked_at.present?
  end

  describe "POST /api/auth/logout" do
    it "204 で、リフレッシュトークンを使えなくして Cookie を消す" do
      raw = RefreshToken.issue_for(user)

      logout(access_token: AccessToken.issue(user), refresh_token: raw)

      expect(response).to have_http_status(:no_content)
      expect(revoked?(raw)).to be(true)
      expect(cookie_cleared?("access_token")).to be(true)
      expect(cookie_cleared?("refresh_token")).to be(true)
      # 消すときも、付けたときと同じ Path にしないと消えない
      expect(set_cookie_attributes("access_token")).to include("path=/api")
      expect(set_cookie_attributes("refresh_token")).to include("path=/api/auth")
    end

    it "ログアウトしたトークンでは更新できない", openapi: false do
      raw = RefreshToken.issue_for(user)
      Prosopite.pause do
        logout(refresh_token: raw)
        post "/api/auth/refresh", headers: cookie_header(refresh_token: raw)
      end

      expect(response).to have_http_status(:unauthorized)
    end

    it "ほかの端末のログインは続く", openapi: false do
      raw = RefreshToken.issue_for(user)
      other = RefreshToken.issue_for(user)

      logout(refresh_token: raw)

      expect(revoked?(other)).to be(false)
    end

    it "ログインしていなくても、トークンがおかしくても 204", openapi: false do
      Prosopite.pause do
        logout
        expect(response).to have_http_status(:no_content)

        logout(access_token: "abc", refresh_token: "no-such-token")
        expect(response).to have_http_status(:no_content)
      end
    end
  end
end
