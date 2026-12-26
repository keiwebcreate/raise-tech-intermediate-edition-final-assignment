require "rails_helper"

RSpec.describe "認証の API：CSRF トークン", type: :request do
  describe "GET /api/auth/csrf" do
    it "ログインしていなくても 204 で、画面が読める Cookie XSRF-TOKEN が付く" do
      get "/api/auth/csrf"

      expect(response).to have_http_status(:no_content)
      expect(set_cookie_value("XSRF-TOKEN")).to be_present
      expect(set_cookie_attributes("XSRF-TOKEN")).to include("samesite=lax", "path=/")
      expect(set_cookie_attributes("XSRF-TOKEN")).not_to include("httponly")
      # 本物のトークンは画面から読めない Cookie に入る
      expect(set_cookie_attributes("csrf_token")).to include("httponly", "samesite=lax")
    end
  end
end
