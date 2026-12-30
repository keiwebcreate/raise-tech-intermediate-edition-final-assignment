require "rails_helper"

RSpec.describe "記事の一覧 timeline（#120）", type: :request, openapi: false do
  include_examples "記事カードの一覧（PR A）", :timeline
end

RSpec.describe "保存した動画のタイムラインAPI", type: :request do
  around { |example| freeze_time { example.run } } # 署名付き URL を比べるため、時刻を固定する
  include GroupPostsHelpers
  let(:user) { create(:user) }

  it "通常とイベントの動画付き投稿をまとめて読み、videoとキーと閲覧URLを返す" do
    allow(PostVideo).to receive(:store)
    saved = Prosopite.pause do
      %w[normal event].map.with_index do |type, index|
        PostCreator.call(user: user, attributes: { type: type, content: "動画#{index}",
          media: [ tmp_video_key(user, index == 0 ? "a" : "b") ], event: (event_input if type == "event") })
      end
    end
    sign_in(user)
    get "/api/timeline", params: { tab: "all" }
    expect(response).to have_http_status(:ok)
    items = response.parsed_body["items"].map { |item| item.fetch("post") }
    expect(items.map { |item| item["id"] }).to contain_exactly(*saved.map(&:id))
    Prosopite.pause do
      saved.each do |post|
        medium = post.media.sole
        expect(items.find { |item| item["id"] == post.id }.fetch("media"))
          .to eq([ { "type" => "video", "key" => medium.s3_key, "url" => MediaStorage.url(medium.s3_key) } ])
      end
    end
  end
end

# タイムライン（timeline.md 7章）。並びと続きの細かい確かめは TimelineQuery の spec に書く
RSpec.describe "タイムラインの API：一覧", type: :request do
  let(:user) { create(:user) }

  before { sign_in(user) }

  def timeline(params = {})
    get "/api/timeline", params: params
  end

  def contents
    response.parsed_body["items"].map { |item| item.dig("post", "content") }
  end

  describe "GET /api/timeline" do
    it "全員の投稿を新しい順に返し、headCursor は一番上の投稿を指す" do
      create(:post, user: user, content: "古い", created_at: 2.days.ago)
      top = create(:post, content: "新しい", book: create(:book, authors: "山田太郎"), created_at: 1.day.ago,
                          edited_at: Time.current)

      timeline(tab: "all")

      expect(response).to have_http_status(:ok)
      expect(contents).to eq([ "新しい", "古い" ])
      expect(response.parsed_body["nextCursor"]).to be_nil
      expect(response.parsed_body["headCursor"]).to eq(top.reload.cursor)
      item = response.parsed_body["items"].first
      expect(item.keys).to contain_exactly("kind", "post")
      expect(item["kind"]).to eq("post")
      expect(item["post"]).to include("id" => top.id, "mine" => false, "canDelete" => false)
      expect(response.parsed_body["items"].last["post"]).to include("mine" => true, "canDelete" => true)
      expect(response.body).not_to include(top.user.email)
    end

    # 投稿ごとに画像を1件ずつ読むと、Prosopite が失敗にする
    it "画像の付いた投稿がいくつあっても、まとめて読む", openapi: false do
      media = 2.times.map { |i| create(:post_medium, post: create(:post, created_at: i.minutes.ago)) }

      timeline

      expect(response.parsed_body["items"].map { |item| item["post"]["media"].map { |m| m["key"] } })
        .to eq(media.map { |medium| [ medium.s3_key ] })
    end

    it "投稿がなければ空で、headCursor は null" do
      timeline

      expect(response.parsed_body).to eq("items" => [], "nextCursor" => nil, "headCursor" => nil)
    end

    it "20件ずつで、nextCursor で続きを読める" do
      author = create(:user)
      books = create_list(:book, 2)
      25.times { |i| create(:post, user: author, book: books[i % 2], content: "投稿#{i}", created_at: i.minutes.ago) }

      timeline
      first = contents
      timeline(cursor: response.parsed_body["nextCursor"])

      expect(first.size).to eq(20)
      expect(first + contents).to eq(Array.new(25) { |i| "投稿#{i}" })
      expect(response.parsed_body["nextCursor"]).to be_nil
    end

    it "tab=following は、自分とフォローしている人の投稿だけ" do
      followed = create(:user)
      create(:follow, follower: user, following: followed)
      create(:post, user: followed, content: "フォローしている人")
      create(:post, user: user, content: "自分")
      create(:post, content: "知らない人")

      timeline(tab: "following")

      expect(response.parsed_body["items"].map { |item| item.dig("post", "content") })
        .to contain_exactly("フォローしている人", "自分")
    end

    it "知らない tab は 400", openapi: false do
      # 1つの例で同じ API を何回も呼ぶので、N+1 の見張り（Prosopite）は止める
      Prosopite.pause do
        [ "xxx", "", [ "all" ] ].each do |tab|
          timeline(tab: tab)

          expect(response).to have_http_status(:bad_request), "tab: #{tab.inspect}"
          expect(response.parsed_body["code"]).to eq("BAD_REQUEST")
        end
      end
    end

    it "読めない cursor は 400" do
      timeline(cursor: "%%%")

      expect(response).to have_http_status(:bad_request)
    end

    it "ログインしていなければ 401" do
      cookies.delete("access_token")

      timeline

      expect(response).to have_http_status(:unauthorized)
    end
  end
end

RSpec.describe "タイムラインAPIのリポスト（#112）", type: :request, openapi: false do
  include RepostHelpers
  include AccountDeletionHelpers
  let(:viewer) { create(:user) }
  let(:author) { create(:user) }
  before { sign_in(viewer) }

  %w[all following].each do |tab|
    it "#{tab} の混在50件を目印だけで最後まで読む" do
      create(:follow, follower: viewer, following: author)
      expected = mixed_reposts(author)
      read = []
      cursor = nil
      Prosopite.pause do
        4.times do
          get "/api/timeline", params: { tab: tab, cursor: cursor }.compact
          expect(response).to have_http_status(:ok)
          read.concat(json_entry_keys(response.parsed_body.fetch("items")))
          cursor = response.parsed_body.fetch("nextCursor")
          break unless cursor
        end
      end
      expect(cursor).to be_nil
      expect(read).to eq(expected)
      expect(read.uniq).to eq(read)
    end
  end

  it "リポストだけに repostedBy と repostedAt があり、headCursor はリポストのid・日時・種類", openapi: {} do
    post = create(:post, user: author, created_at: 2.days.ago)
    row = create(:repost, user: viewer, post: post, created_at: 1.day.ago)
    get "/api/timeline"
    items = response.parsed_body.fetch("items")
    expect(items.map { |item| item["kind"] }).to eq(%w[repost post])
    expect(items.first.keys).to contain_exactly("kind", "post", "repostedBy", "repostedAt")
    expect(items.first["repostedBy"]).to eq(
      "id" => viewer.id, "username" => viewer.username, "displayName" => viewer.display_name, "iconUrl" => nil
    )
    expect(items.first.fetch("repostedAt")).to eq(row.created_at.utc.iso8601(3))
    expect(items.last.keys).to contain_exactly("kind", "post")
    expect(response.parsed_body.fetch("headCursor")).to eq(PageCursor.encode(t: row.created_at, k: 1, i: row.id))
    expect(response.body).not_to include(viewer.email, author.email, "password_digest")
  end

  it "候補20件が全部間に消えても空の成功を返し、nextCursorで残った次の行を読める" do
    group = create(:group, owner: viewer)
    posts = create_list(:post, 21, user: viewer, group: group)
    survivor = create(:user)
    at = Time.utc(2026, 12, 1)
    rows = posts.each_with_index.map do |post, i|
      create(:repost, post: post, user: i.zero? ? survivor : author, created_at: at + i)
    end
    anchor = rows[1]
    fired = false
    hook = sql_hook(/\ASELECT .*`reposts`.*LIMIT/m, on: :finish) do
      next if fired
      fired = true
      User.where(id: author.id).delete_all
    end

    Prosopite.pause do
      with_sql_hook(hook) { get "/api/timeline" }
      expect(fired).to be(true)
      expect(response).to have_http_status(:ok)
      first = response.parsed_body
      expect(first.fetch("items")).to eq([])
      expect(first.fetch("headCursor")).to eq(PageCursor.encode(t: rows.last.created_at, k: 1, i: rows.last.id))
      expect(first.fetch("nextCursor")).to eq(PageCursor.encode(t: anchor.created_at, k: 1, i: anchor.id))

      get "/api/timeline", params: { cursor: first.fetch("nextCursor") }
      expect(response).to have_http_status(:ok)
      expect(json_entry_keys(response.parsed_body.fetch("items"))).to eq([ [ "repost", posts.first.id ] ])
      expect(response.parsed_body.fetch("nextCursor")).to be_nil
    end
  end

  %w[stranger member author].product(%w[all following]).each do |role, tab|
    it "#{tab} で承認制のリポストを #{role} に見せず、公開の投稿とリポストは残る" do
      private_repost_fixture(role)
      sign_in(@private_viewer)
      get "/api/timeline", params: { tab: tab }
      expect(response).to have_http_status(:ok)
      expect(json_entry_keys(response.parsed_body.fetch("items")))
        .to contain_exactly([ "post", @public_post.id ], [ "repost", @public_post.id ])
    end
  end

  it "複数のリポストの人・元投稿・本・画像・数はN+1なくまとめて返す" do
    3.times do
      post = create(:post, book: create(:book))
      create(:post_medium, post: post)
      create(:repost, post: post)
    end
    # この1リクエストは Prosopite を止めない。
    get "/api/timeline"
    expect(response).to have_http_status(:ok)
    items = response.parsed_body.fetch("items")
    expect(items.count { |item| item["kind"] == "repost" }).to eq(3)
    expect(items.map { |item| item.dig("post", "media").size }).to eq([ 1 ] * 6)
    expect(items.map { |item| item.dig("post", "repostCount") }).to eq([ 1 ] * 6)
  end
end

RSpec.describe "タイムラインの API：グループタブ", type: :request do
  include GroupPostsHelpers
  it "参加中だけを Post を包んだ形で返す", openapi: { description: "tab=following は、自分とフォローしている人の投稿だけ。tab=groups は、参加中のグループの投稿だけ" } do
    user = create(:user)
    group = create(:group, :approval)
    create(:group_membership, group: group, user: user)
    target = create(:post, group: group)
    create(:post)
    create(:post, group: create(:group))
    sign_in(user)
    get "/api/timeline", params: { tab: "groups" }
    expect(response).to have_http_status(:ok)
    expect(response.parsed_body.fetch("items").map { |item| [ item["kind"], item.dig("post", "id") ] })
      .to eq([ [ "post", target.id ] ])
    expect(response.parsed_body.fetch("items").first.dig("post", "group")).to eq(group_option(group))
    expect(response.parsed_body.fetch("headCursor")).to eq(target.reload.cursor)
  end

  it "参加していなければ空の成功", openapi: false do
    sign_in(create(:user))
    get "/api/timeline", params: { tab: "groups" }
    expect(response).to have_http_status(:ok)
    expect(response.parsed_body).to eq("items" => [], "nextCursor" => nil, "headCursor" => nil)
  end
end
