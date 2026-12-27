require "rails_helper"

RSpec.describe "投稿の API：グループ外の group は null", type: :request, openapi: false do
  let(:user) { create(:user) }
  let(:book) { create(:book) }
  let(:target) { create(:post, user: user, book: book, post_type: "event", content: "#公開読書") }

  before do
    create(:event, post: target)
    Post.transaction { HashtagRecorder.call(post: target, text: target.content) }
    sign_in(user)
  end

  %w[show timeline book_posts book_events hashtag profile my_events].each do |place|
    it place do
      path = case place
      when "show" then "/api/posts/#{target.id}"
      when "timeline" then "/api/timeline"
      when "book_posts" then "/api/books/#{book.id}/posts"
      when "book_events" then "/api/books/#{book.id}/events"
      when "hashtag" then "/api/hashtags/#{ERB::Util.url_encode('公開読書')}/posts"
      when "profile" then "/api/users/#{user.username}/posts"
      else "/api/events?tab=hosting"
      end
      get path
      expect(response).to have_http_status(:ok)
      items = place == "show" ? [ response.parsed_body ] : response.parsed_body.fetch("items")
      posts = items.map { |item| item["post"] || item }
      expect(posts.map { |post| post["id"] }).to eq([ target.id ])
      expect(posts.map { |post| post.fetch("group") }).to eq([ nil ])
    end
  end

  it "update" do
    patch "/api/posts/#{target.id}", params: { content: "本文を変更" }, as: :json
    expect(response).to have_http_status(:ok)
    expect(response.parsed_body.fetch("group")).to be_nil
  end
end
