require "rails_helper"

RSpec.describe "下書きの詳細 API", type: :request do
  include ArticleDraftHelpers
  let(:user) { create(:user) }
  before { sign_in(user) }

  it "本人には画像URLと関連を含む正確な200を返す" do
    freeze_time do
      draft = draft_with_images(user: user, group: create(:group), book: create(:book))
      get "/api/articles/drafts/#{draft.id}"
      expect(response).to have_http_status(:ok)
      expect_draft_json(response.parsed_body, draft)
    end
  end

  it "画像・グループ・本がなければ null", openapi: false do
    draft = create(:article_draft, user: user)
    get "/api/articles/drafts/#{draft.id}"
    expect(response).to have_http_status(:ok)
    expect_draft_json(response.parsed_body, draft)
  end

  %w[他人 グループ管理者 存在しない].each do |kind|
    it "#{kind}には同じ404", openapi: (kind == "存在しない" ? {} : false) do
      group = kind == "グループ管理者" ? create(:group, owner: user) : create(:group)
      draft = create(:article_draft, group: group)
      id = kind == "存在しない" ? 0 : draft.id
      get "/api/articles/drafts/#{id}"
      expect_draft_error(:not_found, "DRAFT_NOT_FOUND", "この下書きは見つかりません")
      expect(ArticleDraft.exists?(draft.id)).to be(true)
    end
  end

  it "ログインなしは401" do
    cookies.delete("access_token")
    get "/api/articles/drafts/0"
    expect_draft_error(:unauthorized, "UNAUTHENTICATED", "ログインの有効期限が切れました。もう一度ログインしてください")
  end
end
