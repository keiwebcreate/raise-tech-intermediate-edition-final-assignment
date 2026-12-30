require "rails_helper"

RSpec.describe "記事 API の CSRF", type: :request, openapi: false do
  include ArticleHelpers
  let(:user) { create(:user) }

  around do |example|
    original = ApplicationController.allow_forgery_protection
    ApplicationController.allow_forgery_protection = true
    Prosopite.pause { example.run }
  ensure
    ApplicationController.allow_forgery_protection = original
  end

  before { sign_in(user) }

  it "公開・編集にトークンがなければ403、行は変更しない" do
    article = published_article(user: user)
    post "/api/articles", params: { title: "題名", blocks: [ paragraph ] }, as: :json
    expect(response).to have_http_status(:forbidden)
    expect(response.parsed_body.fetch("code")).to eq("CSRF_TOKEN_INVALID")
    patch "/api/articles/#{article.post_id}", params: { title: "変更" }, as: :json
    expect(response).to have_http_status(:forbidden)
    expect(response.parsed_body.fetch("code")).to eq("CSRF_TOKEN_INVALID")
    expect(Article.count).to eq(1)
    expect(article.reload.title).to eq("記事の題名")
  end

  it "正しいトークンがあれば公開・編集できる" do
    get "/api/auth/csrf"
    headers = { "X-CSRF-Token" => cookies["XSRF-TOKEN"] }
    post "/api/articles", params: { title: "題名", blocks: [ paragraph ] }, as: :json, headers: headers
    expect(response).to have_http_status(:created)
    id = response.parsed_body.fetch("id")
    patch "/api/articles/#{id}", params: { title: "変更" }, as: :json, headers: headers
    expect(response).to have_http_status(:ok)
  end
end
