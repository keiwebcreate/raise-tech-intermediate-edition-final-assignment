require "rails_helper"

# 申し込み・取り消し・中止は、CSRF のトークンが要る（event.md 7章）
RSpec.describe "イベントの API：CSRF", type: :request, openapi: false do
  around do |example|
    original = ApplicationController.allow_forgery_protection
    ApplicationController.allow_forgery_protection = true
    Prosopite.pause { example.run }
  ensure
    ApplicationController.allow_forgery_protection = original
  end

  let(:user) { create(:user) }
  let(:event) { create(:event) }
  let(:path) { "/api/posts/#{event.post_id}/participation" }

  before { sign_in(user) }

  it "トークンがなければ 403 で、何も変わらない" do
    put path
    expect(response).to have_http_status(:forbidden)
    expect(EventParticipation.count).to eq(0)

    create(:event_participation, event: event, user: user)
    delete path
    expect(response).to have_http_status(:forbidden)
    expect(EventParticipation.count).to eq(1)
  end

  it "トークンがあれば通る" do
    get "/api/auth/csrf"

    put path, headers: { "X-CSRF-Token" => cookies["XSRF-TOKEN"] }

    expect(response).to have_http_status(:ok)
  end

  it "中止も、トークンがなければ 403 で、何も変わらない" do
    sign_in(event.post.user)

    post "/api/posts/#{event.post_id}/event_cancellation"

    expect(response).to have_http_status(:forbidden)
    expect(event.reload.canceled_at).to be_nil
  end
end
