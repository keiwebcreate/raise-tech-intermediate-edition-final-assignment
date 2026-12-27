require "rails_helper"

# コメントを書く・消す・いいねは、CSRF のトークンが要る（comment.md 7章、like.md 7章）
RSpec.describe "コメントの API：CSRF", type: :request, openapi: false do
  around do |example|
    original = ApplicationController.allow_forgery_protection
    ApplicationController.allow_forgery_protection = true
    Prosopite.pause { example.run }
  ensure
    ApplicationController.allow_forgery_protection = original
  end

  let(:user) { create(:user) }
  let!(:target) { create(:comment, user: user) }

  before { sign_in(user) }

  it "トークンがなければ 403 で、何も変わらない" do
    post "/api/posts/#{target.post_id}/comments", params: { content: "本文" }, as: :json
    expect(response).to have_http_status(:forbidden)

    put "/api/comments/#{target.id}/like"
    expect(response).to have_http_status(:forbidden)
    expect(CommentLike.count).to eq(0)

    create(:comment_like, comment: target, user: user)
    delete "/api/comments/#{target.id}/like"
    expect(response).to have_http_status(:forbidden)
    expect(CommentLike.count).to eq(1)

    delete "/api/comments/#{target.id}"
    expect(response).to have_http_status(:forbidden)

    expect(Comment.ids).to eq([ target.id ])
  end

  it "トークンがあれば通る" do
    get "/api/auth/csrf"

    post "/api/posts/#{target.post_id}/comments", params: { content: "本文" }, as: :json,
                                                  headers: { "X-CSRF-Token" => cookies["XSRF-TOKEN"] }

    expect(response).to have_http_status(:created)
  end
end
