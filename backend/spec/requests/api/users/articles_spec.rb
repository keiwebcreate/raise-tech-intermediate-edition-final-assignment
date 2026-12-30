require "rails_helper"

RSpec.describe "プロフィールの記事 API（UserArticles）", type: :request do
  include ArticleHelpers
  let(:viewer) { create(:user) }
  let(:author) { create(:user) }
  before { sign_in(viewer) }

  it "本人の記事だけを新しい順に返す。通常投稿・他人・リポストは除く" do
    older, newer = Prosopite.pause do
      [ published_article(user: author, post_attributes: { created_at: 2.days.ago }),
        published_article(user: author, post_attributes: { created_at: 1.day.ago }) ]
    end
    create(:post, user: author)
    other = published_article
    create(:repost, user: author, post: other.post)
    get "/api/users/#{author.username}/articles"
    expect(response).to have_http_status(:ok)
    expect(response.parsed_body.keys).to contain_exactly("items", "nextCursor")
    items = response.parsed_body.fetch("items")
    expect(items.map { |row| row.fetch("id") }).to eq([ newer.post_id, older.post_id ])
    expect_article_card(items.first, newer)
    expect(response.parsed_body.fetch("nextCursor")).to be_nil
  end

  it "20件と続きで重複も漏れもなく、同じ日時でも id の降順" do
    rows = Prosopite.pause do
      Array.new(21) { published_article(user: author, post_attributes: { created_at: Time.utc(2026, 12, 1) }) }
    end
    Prosopite.pause do
      get "/api/users/#{author.username}/articles"
      expect(response).to have_http_status(:ok)
      first = response.parsed_body.fetch("items").map { |row| row.fetch("id") }
      expect(first.size).to eq(20)
      cursor = response.parsed_body.fetch("nextCursor")
      expect(cursor).to be_present
      get "/api/users/#{author.username}/articles", params: { cursor: cursor }
      expect(response).to have_http_status(:ok)
      expect(first + response.parsed_body.fetch("items").map { |row| row.fetch("id") }).to eq(rows.reverse.map(&:post_id))
      expect(response.parsed_body.fetch("nextCursor")).to be_nil
    end
  end

  %w[author member owner stranger pending left].each do |role|
    it "承認制の記事を見る #{role}", openapi: false do
      group = create(:group, :approval)
      article = published_article(user: author, post_attributes: { group: group })
      actor = case role
      when "author" then author
      when "owner" then group.owner
      else viewer
      end
      create(:group_membership, group: group, user: viewer) if role == "member"
      create(:group_membership, :pending, group: group, user: viewer) if role == "pending"
      create(:group_membership, group: group, user: viewer).destroy! if role == "left"
      sign_in(actor)
      get "/api/users/#{author.username}/articles"
      expect(response).to have_http_status(:ok)
      ids = response.parsed_body.fetch("items").map { |row| row.fetch("id") }
      expect(ids).to eq(%w[author member owner].include?(role) ? [ article.post_id ] : [])
    end
  end

  it "me は自分", openapi: false do
    article = published_article(user: viewer)
    get "/api/users/me/articles"
    expect(response).to have_http_status(:ok)
    expect(response.parsed_body.fetch("items").sole).to include("id" => article.post_id, "mine" => true)
  end

  it "目印の400は利用者の404より先" do
    get "/api/users/no_such_user/articles", params: { cursor: "bad" }
    expect(response).to have_http_status(:bad_request)
    expect(response.parsed_body.fetch("code")).to eq("BAD_REQUEST")
  end

  it "存在しない利用者は404" do
    get "/api/users/no_such_user/articles"
    expect(response).to have_http_status(:not_found)
    expect(response.parsed_body.fetch("code")).to eq("USER_NOT_FOUND")
  end

  it "ログインなしは401" do
    cookies.delete("access_token")
    get "/api/users/me/articles"
    expect(response).to have_http_status(:unauthorized)
    expect(response.parsed_body.fetch("code")).to eq("UNAUTHENTICATED")
  end

  it "UserArticles は viewer・author・position を受け取る", openapi: false do
    article = published_article(user: author)
    rows, cursor = UserArticles.call(viewer: viewer, author: author, position: nil)
    expect(rows.map(&:id)).to eq([ article.post_id ])
    expect(cursor).to be_nil
  end
end
