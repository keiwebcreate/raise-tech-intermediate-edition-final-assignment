require "rails_helper"

RSpec.describe "下書きは一覧と検索に漏れない", type: :request, openapi: false do
  include ArticleDraftHelpers
  let(:user) { create(:user) }
  let(:group) { create(:group, owner: user) }
  let(:book) { create(:book) }
  let(:secret) { "draftsecret124" }

  before do
    create(:article_draft, user: user, group: group, book: book, title: secret, blocks: [ paragraph("##{secret}") ])
    sign_in(user)
  end

  %w[timeline profile_posts profile_articles group book hashtag hashtag_search user_search group_search].each do |surface|
    it "#{surface} に下書きの題名・本文・本との関連・ハッシュタグが現れない" do
      case surface
      when "timeline" then get "/api/timeline"
      when "profile_posts" then get "/api/users/#{user.username}/posts"
      when "profile_articles" then get "/api/users/#{user.username}/articles"
      when "group" then get "/api/groups/#{group.id}/posts"
      when "book" then get "/api/books/#{book.id}/posts"
      when "hashtag" then get "/api/hashtags/#{secret}/posts"
      when "hashtag_search" then get "/api/hashtags", params: { q: secret }
      when "user_search" then get "/api/users", params: { q: secret }
      when "group_search" then get "/api/groups", params: { tab: "explore", q: secret }
      end
      expect(response).to have_http_status(:ok)
      expect(response.parsed_body.fetch("items")).to eq([])
      expect(response.body).not_to include(secret, book.title)
      expect(Post.where(user: user)).to be_empty
      expect(Hashtag.where(name: secret)).to be_empty
      expect(PostHashtag.count).to eq(0)
    end
  end
end
