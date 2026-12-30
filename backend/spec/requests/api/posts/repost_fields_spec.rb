require "rails_helper"

RSpec.describe "記事の一覧 repost（#120）", type: :request, openapi: false do
  include_examples "記事カードの一覧（PR A）", :repost
end

RSpec.describe "Post のリポスト項目（#112 受け渡し5）", type: :request, openapi: false do
  include AccountDeletionHelpers

  let(:viewer) { create(:user) }
  let(:book) { create(:book) }
  let(:target) { create(:post, user: viewer, book: book) }
  before { sign_in(viewer) }

  def populated
    create(:repost, post: target, user: viewer)
    create(:repost, post: target)
    create(:repost)
  end

  def expect_fields(post)
    expect(post).to include("repostCount" => 2, "reposted" => true, "canRepost" => true)
  end

  it "タイムラインの投稿とリポストのどちらにも入る" do
    populated
    get "/api/timeline"
    items = response.parsed_body.fetch("items").select { |item| item.dig("post", "id") == target.id }
    expect(items.map { |item| item["kind"] }).to contain_exactly("post", "repost", "repost")
    items.each { |item| expect_fields(item.fetch("post")) }
  end

  it "本の投稿一覧" do
    populated
    get "/api/books/#{book.id}/posts"
    expect_fields(response.parsed_body.fetch("items").sole)
  end

  it "プロフィールの投稿一覧" do
    populated
    get "/api/users/me/posts"
    response.parsed_body.fetch("items").each { |item| expect_fields(item.fetch("post")) }
    expect(response.parsed_body.fetch("items").size).to eq(2)
  end

  it "投稿の詳細" do
    populated
    get "/api/posts/#{target.id}"
    expect_fields(response.parsed_body)
  end

  it "投稿を直した返事" do
    populated
    patch "/api/posts/#{target.id}", params: { content: "変更後" }, as: :json
    expect(response).to have_http_status(:ok)
    expect_fields(response.parsed_body)
  end

  it "投稿を作った返事は0・false・true" do
    post "/api/posts", params: { type: "normal", content: "新しい投稿" }, as: :json
    expect(response).to have_http_status(:created)
    expect(response.parsed_body).to include("repostCount" => 0, "reposted" => false, "canRepost" => true)
  end

  it "ハッシュタグの一覧は元の投稿1件に数と状態を付ける" do
    populated
    target.update!(content: "#repostfields")
    Post.transaction { HashtagRecorder.call(post: target, text: target.content) }
    get "/api/hashtags/repostfields/posts"
    expect(response).to have_http_status(:ok)
    expect_fields(response.parsed_body.fetch("items").sole)
  end

  %w[books groups hosting].each do |mode|
    it "#{mode} のイベント一覧にも元の投稿1件に数と状態を付ける" do
      group = create(:group, owner: viewer) if mode == "groups"
      target.update!(post_type: "event", group: group)
      create(:event, post: target)
      populated
      url = case mode
      when "books" then "/api/books/#{book.id}/events"
      when "groups" then "/api/groups/#{group.id}/events"
      else "/api/events?tab=hosting"
      end
      get url
      expect(response).to have_http_status(:ok)
      expect_fields(response.parsed_body.fetch("items").sole)
    end
  end

  it "グループタブでも元の投稿1件に数と状態を付ける" do
    group = create(:group, owner: viewer)
    target.update!(group: group)
    populated
    get "/api/timeline", params: { tab: "groups" }
    expect(response).to have_http_status(:ok)
    items = response.parsed_body.fetch("items")
    expect(items.sole["kind"]).to eq("post")
    expect_fields(items.sole.fetch("post"))
  end

  it "投稿の中身を読んだ直後にグループが消えても、行を残し canRepost は false、group は null" do
    group = create(:group)
    create(:group_membership, group: group, user: viewer)
    post = create(:post, group: group)
    # 候補の id・日時だけを読む SQL ではなく、中身を読んだあと、関連の group を読む前に消す。
    hook = sql_hook(/\ASELECT `posts`\.\* FROM `posts`/m, on: :finish) do
      Group.where(id: group.id).delete_all
    end

    begin
      with_sql_hook(hook) { get "/api/timeline", params: { tab: "groups" } }
    ensure
      expect(hook.count).to eq(1)
    end

    expect(response).to have_http_status(:ok)
    item = response.parsed_body.fetch("items").sole
    expect(item.fetch("kind")).to eq("post")
    expect(item.fetch("post")).to include("id" => post.id, "canRepost" => false, "group" => nil)
  end

  %w[open approval].each do |policy|
    it "#{policy} の詳細とグループ一覧の canRepost" do
      group = create(:group, join_policy: policy, owner: viewer)
      post = create(:post, group: group, user: viewer)
      Prosopite.pause do
        get "/api/posts/#{post.id}"
        expect(response.parsed_body).to include("canRepost" => (policy == "open"))
        get "/api/groups/#{group.id}/posts"
        expect(response).to have_http_status(:ok)
        expect(response.parsed_body.fetch("items").sole).to include("canRepost" => (policy == "open"))
      end
    end
  end
end
