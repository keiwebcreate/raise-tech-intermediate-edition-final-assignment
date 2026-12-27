require "rails_helper"

# フォローする・やめるは、CSRF のトークンが要る（profile.md 7章）
RSpec.describe "ユーザーの API：フォローの CSRF", type: :request, openapi: false do
  around do |example|
    original = ApplicationController.allow_forgery_protection
    ApplicationController.allow_forgery_protection = true
    Prosopite.pause { example.run }
  ensure
    ApplicationController.allow_forgery_protection = original
  end

  let(:user) { create(:user) }
  let!(:taro) { create(:user, username: "taro") }

  before { sign_in(user) }

  it "トークンがなければ 403 で、何も変わらない" do
    put "/api/users/taro/follow"
    expect(response).to have_http_status(:forbidden)
    expect(Follow.count).to eq(0)

    create(:follow, follower: user, following: taro)
    delete "/api/users/taro/follow"
    expect(response).to have_http_status(:forbidden)
    expect(Follow.count).to eq(1)
  end

  it "トークンがあれば通る" do
    get "/api/auth/csrf"

    put "/api/users/taro/follow", headers: { "X-CSRF-Token" => cookies["XSRF-TOKEN"] }

    expect(response).to have_http_status(:ok)
  end
end
