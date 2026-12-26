require "rails_helper"

RSpec.describe "認証の API：ログインの更新", type: :request do
  let(:user) { create(:user) }

  # ブラウザは、アクセストークンの Cookie を持っていれば一緒に送る（Path が /api のため）
  def refresh(raw)
    post "/api/auth/refresh", headers: raw ? cookie_header(access_token: "old", refresh_token: raw) : {}
  end

  def expect_unauthenticated_and_cleared(raw)
    expect(response).to have_http_status(:unauthorized)
    expect(response.parsed_body["code"]).to eq("UNAUTHENTICATED")
    return unless raw

    expect(cookie_cleared?("access_token")).to be(true)
    expect(cookie_cleared?("refresh_token")).to be(true)
  end

  describe "POST /api/auth/refresh" do
    it "204 で、2つの Cookie を新しくする" do
      raw = RefreshToken.issue_for(user)

      refresh(raw)

      expect(response).to have_http_status(:no_content)
      expect(AccessToken.user_id_from(set_cookie_value("access_token"))).to eq(user.id)
      expect(set_cookie_value("refresh_token")).to be_present
      expect(set_cookie_value("refresh_token")).not_to eq(raw)
      expect(set_cookie_attributes("refresh_token")).to include("path=/api/auth", "httponly", "samesite=lax")
    end

    it "リフレッシュトークンがなければ 401" do
      refresh(nil)

      expect_unauthenticated_and_cleared(nil)
    end

    it "期限切れは 401 で、Cookie を消す", openapi: false do
      freeze_time
      raw = RefreshToken.issue_for(user)
      travel 7.days

      refresh(raw)

      expect_unauthenticated_and_cleared(raw)
    end

    it "使用済みのトークンがもう一度来たら 401 で、新しいほうも使えなくなる", openapi: false do
      old = RefreshToken.issue_for(user)
      Prosopite.pause { refresh(old) }
      newer = set_cookie_value("refresh_token")

      Prosopite.pause { refresh(old) }
      expect_unauthenticated_and_cleared(old)

      Prosopite.pause { refresh(newer) }
      expect(response).to have_http_status(:unauthorized)
    end
  end
end
