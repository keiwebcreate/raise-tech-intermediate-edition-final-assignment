require "rails_helper"

RSpec.describe "下書きの一覧 API", type: :request do
  include ArticleDraftHelpers
  let(:user) { create(:user) }
  before { sign_in(user) }

  it "本人だけを更新日時・同時刻ならIDの降順で全部返し、概要の4項目だけにする" do
    now = Time.current.change(usec: 0)
    drafts = create_list(:article_draft, 20, user: user, updated_at: now)
    drafts.first.update!(updated_at: now + 1.hour, title: "", blocks: [ paragraph("あ" * 101) ])
    create(:article_draft, updated_at: now + 2.hours, title: "他人の秘密")
    get "/api/articles/drafts"
    expect(response).to have_http_status(:ok)
    expect(response.parsed_body.keys).to eq([ "items" ])
    items = response.parsed_body.fetch("items")
    expect(items.map { |item| item.fetch("id") }).to eq([ drafts.first.id ] + drafts.drop(1).reverse.map(&:id))
    expect(items.first).to eq("id" => drafts.first.id, "title" => "", "excerpt" => "あ" * 100 + "…",
                             "updatedAt" => (now + 1.hour).iso8601(3))
    expect(items).to all(satisfy { |item| item.keys.sort == %w[excerpt id title updatedAt] })
    expect(response.body).not_to include("blocks", "他人の秘密")
  end

  it "0件は空の items", openapi: false do
    get "/api/articles/drafts"
    expect(response).to have_http_status(:ok)
    expect(response.parsed_body).to eq("items" => [])
  end

  it "ログインなしは401" do
    cookies.delete("access_token")
    get "/api/articles/drafts"
    expect_draft_error(:unauthorized, "UNAUTHENTICATED", "ログインの有効期限が切れました。もう一度ログインしてください")
  end
end
