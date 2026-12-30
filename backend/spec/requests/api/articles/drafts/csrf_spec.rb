require "rails_helper"

RSpec.describe "下書き API の CSRF", type: :request, openapi: false do
  include ArticleDraftHelpers
  let(:user) { create(:user) }
  before { sign_in(user) }

  around do |example|
    original = ApplicationController.allow_forgery_protection
    ApplicationController.allow_forgery_protection = true
    Prosopite.pause { example.run }
  ensure
    ApplicationController.allow_forgery_protection = original
  end

  %i[post patch delete].each do |method|
    it "#{method} にトークンがなければ403で、行を変えない" do
      draft = create(:article_draft, user: user)
      before = draft.attributes
      path = method == :post ? "/api/articles/drafts" : "/api/articles/drafts/#{draft.id}"
      public_send(method, path, params: { title: "変更", blocks: [] }, as: :json)
      expect_draft_error(:forbidden, "CSRF_TOKEN_INVALID", "画面を再読み込みしてから、もう一度お試しください")
      expect(ArticleDraft.count).to eq(1)
      expect(draft.reload.attributes).to eq(before)
    end
  end

  it "正しいトークンなら作成・保存・削除できる" do
    get "/api/auth/csrf"
    headers = { "X-CSRF-Token" => cookies["XSRF-TOKEN"] }
    post "/api/articles/drafts", params: { title: "", blocks: [] }, as: :json, headers: headers
    expect(response).to have_http_status(:created)
    id = response.parsed_body.fetch("id")
    patch "/api/articles/drafts/#{id}", params: { title: "変更" }, as: :json, headers: headers
    expect(response).to have_http_status(:ok)
    delete "/api/articles/drafts/#{id}", headers: headers
    expect(response).to have_http_status(:no_content)
    expect(ArticleDraft.exists?(id)).to be(false)
  end
end
