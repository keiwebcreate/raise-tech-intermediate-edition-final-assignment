require "rails_helper"

# プロフィールを直すのと、アイコンを送るのは、CSRF のトークンが要る（profile.md 7章）
RSpec.describe "ユーザーの API：プロフィールの CSRF", type: :request, openapi: false do
  around do |example|
    original = ApplicationController.allow_forgery_protection
    ApplicationController.allow_forgery_protection = true
    # 1つの例で同じ API を何回も呼ぶので、N+1 の見張り（Prosopite）は止める
    Prosopite.pause { example.run }
  ensure
    ApplicationController.allow_forgery_protection = original
  end

  let(:user) { create(:user, display_name: "もとの名前") }

  before { sign_in(user) }

  it "トークンがなければ 403 で、何も変わらない" do
    patch "/api/users/me", params: { displayName: "書き換え" }, as: :json
    expect(response).to have_http_status(:forbidden)

    post "/api/media/icons", params: { file: image_upload }
    expect(response).to have_http_status(:forbidden)

    expect(user.reload.display_name).to eq("もとの名前")
    expect(MediaStorage.client.api_requests).to be_empty
  end

  it "トークンがあれば通る" do
    get "/api/auth/csrf"

    patch "/api/users/me", params: { displayName: "新しい名前" }, as: :json,
                           headers: { "X-CSRF-Token" => cookies["XSRF-TOKEN"] }

    expect(response).to have_http_status(:ok)
  end
end
