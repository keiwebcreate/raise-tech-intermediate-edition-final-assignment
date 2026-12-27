require "rails_helper"

# 投稿の作る・直す・消すは、CSRF のトークンが要る（post.md 7章）。テストの初期は無効なので、この spec だけ有効にする
RSpec.describe "投稿の API：CSRF", type: :request, openapi: false do
  around do |example|
    original = ApplicationController.allow_forgery_protection
    ApplicationController.allow_forgery_protection = true
    # 1つの例で同じ API を何回も呼ぶので、N+1 の見張り（Prosopite）は止める
    Prosopite.pause { example.run }
  ensure
    ApplicationController.allow_forgery_protection = original
  end

  let(:user) { create(:user) }
  let!(:target) { create(:post, user: user, content: "はじめの本文") }

  before { sign_in(user) }

  it "トークンがなければ 403 で、何も変わらない" do
    post "/api/posts", params: { type: "normal", content: "本文" }, as: :json
    expect(response).to have_http_status(:forbidden)

    patch "/api/posts/#{target.id}", params: { content: "書き換え" }, as: :json
    expect(response).to have_http_status(:forbidden)

    delete "/api/posts/#{target.id}"
    expect(response).to have_http_status(:forbidden)

    expect(Post.pluck(:content)).to eq([ "はじめの本文" ])
  end

  it "トークンがあれば通る" do
    get "/api/auth/csrf"

    post "/api/posts", params: { type: "normal", content: "本文" }, as: :json,
                       headers: { "X-CSRF-Token" => cookies["XSRF-TOKEN"] }

    expect(response).to have_http_status(:created)
  end
end
