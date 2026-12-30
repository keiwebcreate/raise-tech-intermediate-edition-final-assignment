require "rails_helper"

RSpec.describe "下書きの削除 API", type: :request do
  include ArticleDraftHelpers
  let(:user) { create(:user) }
  before { sign_in(user) }

  it "本人だけが消せて204、本文は空" do
    draft = draft_with_images(user: user)
    delete "/api/articles/drafts/#{draft.id}"
    expect(response).to have_http_status(:no_content)
    expect(response.body).to eq("")
    expect(ArticleDraft.exists?(draft.id)).to be(false)
  end

  %w[他人 グループ管理者 存在しない].each do |kind|
    it "#{kind}には同じ404", openapi: (kind == "存在しない" ? {} : false) do
      group = kind == "グループ管理者" ? create(:group, owner: user) : create(:group)
      draft = create(:article_draft, group: group)
      delete "/api/articles/drafts/#{kind == '存在しない' ? 0 : draft.id}"
      expect_draft_error(:not_found, "DRAFT_NOT_FOUND", "この下書きは見つかりません")
      expect(ArticleDraft.exists?(draft.id)).to be(true)
    end
  end

  it "ログインなしは401" do
    cookies.delete("access_token")
    delete "/api/articles/drafts/0"
    expect_draft_error(:unauthorized, "UNAUTHENTICATED", "ログインの有効期限が切れました。もう一度ログインしてください")
  end
end
