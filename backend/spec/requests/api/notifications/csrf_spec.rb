require "rails_helper"

RSpec.describe "通知の API：既読の CSRF", type: :request, openapi: false do
  include NotificationHelpers

  around do |example|
    original = ApplicationController.allow_forgery_protection
    ApplicationController.allow_forgery_protection = true
    Prosopite.pause { example.run }
  ensure
    ApplicationController.allow_forgery_protection = original
  end

  before do
    notification_people
    sign_in(@recipient)
  end

  it "トークンなしは、ログイン・人の違い・入力の誤りより先に 403 で未読のまま" do
    row = notice
    [ true, false ].each do |logged_in|
      cookies.delete("access_token") unless logged_in
      post "/api/notifications/read", params: { untilId: "invalid" }, as: :json,
           headers: { "X-User-Id" => @other.id.to_s }
      expect(response).to have_http_status(:forbidden)
      expect(response.parsed_body["code"]).to eq("CSRF_TOKEN_INVALID")
      expect(row.reload.read_at).to be_nil
    end
  end

  it "正しいトークンがあれば既読にできる" do
    row = notice
    get "/api/auth/csrf"
    post "/api/notifications/read", params: { untilId: row.id }, as: :json,
         headers: { "X-CSRF-Token" => cookies["XSRF-TOKEN"] }
    expect(response).to have_http_status(:ok)
    expect(row.reload.read_at).to be_present
  end
end
