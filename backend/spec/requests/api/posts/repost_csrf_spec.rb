require "rails_helper"

# リポスト・取り消しは、CSRF のトークンが要る（repost.md 7章）
RSpec.describe "投稿の API：リポストの CSRF", type: :request, openapi: false do
  around do |example|
    original = ApplicationController.allow_forgery_protection
    ApplicationController.allow_forgery_protection = true
    Prosopite.pause { example.run }
  ensure
    ApplicationController.allow_forgery_protection = original
  end

  let(:user) { create(:user) }
  let!(:target) { create(:post) }

  before { sign_in(user) }

  it "トークンがなければ 403 で、何も変わらない" do
    put "/api/posts/#{target.id}/repost"
    expect(response).to have_http_status(:forbidden)
    expect(Repost.count).to eq(0)

    create(:repost, post: target, user: user)
    delete "/api/posts/#{target.id}/repost"
    expect(response).to have_http_status(:forbidden)
    expect(Repost.count).to eq(1)
  end

  it "トークンがあれば通る" do
    get "/api/auth/csrf"

    put "/api/posts/#{target.id}/repost", headers: { "X-CSRF-Token" => cookies["XSRF-TOKEN"] }

    expect(response).to have_http_status(:ok)
  end
end
