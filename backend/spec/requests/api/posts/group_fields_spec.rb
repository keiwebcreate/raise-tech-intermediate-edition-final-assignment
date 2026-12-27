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

# canDelete は、本人か、その投稿のグループの管理者（post.md 4.5）
RSpec.describe "投稿の API：グループの投稿の canDelete", type: :request, openapi: false do
  include GroupPostsHelpers
  let(:owner) { create(:user) }
  let(:author) { create(:user, username: "author") }
  let(:member) { create(:user) }
  let(:other_owner) { create(:group).owner }
  let(:book) { create(:book) }
  let(:group) { create(:group, owner: owner) }
  let(:target) do
    create(:post, group: group, user: author, book: book, post_type: "event", content: "#公開読書")
  end

  before do
    Prosopite.pause do
      [ author, member, other_owner ].each { |user| create(:group_membership, group: group, user: user) }
      event = create(:event, post: target)
      [ owner, member, other_owner ].each { |user| create(:event_participation, event: event, user: user) }
      Post.transaction { HashtagRecorder.call(post: target, text: target.content) }
    end
  end

  def path_of(place)
    case place
    when "show" then "/api/posts/#{target.id}"
    when "timeline" then "/api/timeline?tab=groups"
    when "group_posts" then "/api/groups/#{group.id}/posts"
    when "group_events" then "/api/groups/#{group.id}/events"
    when "profile" then "/api/users/#{author.username}/posts"
    when "book_posts" then "/api/books/#{book.id}/posts"
    when "book_events" then "/api/books/#{book.id}/events"
    when "hashtag" then "/api/hashtags/#{ERB::Util.url_encode('公開読書')}/posts"
    else "/api/events?tab=upcoming"
    end
  end

  def returned_posts(place)
    items = place == "show" ? [ response.parsed_body ] : response.parsed_body.fetch("items")
    items.map { |item| item["post"] || item }
  end

  %w[author owner member other_owner].each do |role|
    %w[show timeline group_posts group_events profile book_posts book_events hashtag events].each do |place|
      # 「開いた自分のイベント」などは開催者本人の一覧なので、参加者の一覧には開催者を入れない
      next if place == "events" && role == "author"

      it "#{role}・#{place}" do
        sign_in(public_send(role))

        get path_of(place)

        expect(response).to have_http_status(:ok)
        posts = returned_posts(place)
        expect(posts.map { |post| post["id"] }).to eq([ target.id ])
        expect(posts.map { |post| post.values_at("canDelete", "mine") })
          .to eq([ [ %w[author owner].include?(role), role == "author" ] ])
      end
    end
  end

  it "本人の編集の返事も canDelete は true" do
    sign_in(author)

    patch "/api/posts/#{target.id}", params: { content: "本文を変更" }, as: :json

    expect(response).to have_http_status(:ok)
    expect(response.parsed_body.values_at("canDelete", "mine")).to eq([ true, true ])
  end

  # 管理者には投稿の削除ができても、コメントは本人だけ
  it "管理者でも、ほかの人のコメントの canDelete は false で、消せない" do
    comment = create(:comment, post: target, user: member)
    sign_in(owner)

    get "/api/posts/#{target.id}/comments"
    expect(response).to have_http_status(:ok)
    expect(response.parsed_body.fetch("items").map { |item| item["canDelete"] }).to eq([ false ])

    delete "/api/comments/#{comment.id}"
    expect(response).to have_http_status(:not_found)
    expect(response.parsed_body["code"]).to eq("COMMENT_NOT_FOUND")
    expect(Comment.exists?(comment.id)).to be(true)
  end

  it "グループの数が増えても、canDelete のための SQL は増えない" do
    sign_in(owner)
    # 同じ API を何度も呼ぶので、Prosopite は止めて、SQL の本数を数える
    counts = Prosopite.pause do
      [ 1, 3 ].map do |size|
        Post.where.not(id: target.id).delete_all
        size.times do
          other_group = create(:group, owner: owner)
          create(:post, group: other_group, user: create(:user))
        end
        get "/api/timeline?tab=groups" # 初回の読み込みを測定から外す
        queries = recorded_sql { ActiveRecord::Base.uncached { get "/api/timeline?tab=groups" } }
        expect(response).to have_http_status(:ok)
        posts = response.parsed_body.fetch("items").map { |item| item["post"] }
        expect(posts.size).to eq(size + 1)
        expect(posts.map { |post| post["canDelete"] }).to all(be(true))
        queries.size
      end
    end

    expect(counts.last).to eq(counts.first)
  end
end
