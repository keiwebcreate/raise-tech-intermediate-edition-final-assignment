require "rails_helper"

# タイムラインの「すべて」と「フォロー中」（timeline.md 3章・4章・7章）
RSpec.describe TimelineQuery do
  let(:user) { create(:user) }
  let(:other) { create(:user) }
  let(:base) { Time.utc(2026, 12, 1, 0, 0, 0) }

  def create_post(content, at:, user: other)
    create(:post, user: user, content: content, created_at: at)
  end

  def page(cursor = nil)
    TimelineQuery.page(user: user, position: PageCursor.decode(cursor, t: :time, i: :id))
  end

  def new_count(cursor)
    TimelineQuery.new_count(user: user, position: PageCursor.decode(cursor, t: :time, i: :id))
  end

  def contents(result)
    result.posts.map(&:content)
  end

  # 1ページ目から続きがなくなるまで読む
  def read_all
    pages = [ page ]
    pages << page(pages.last.next_cursor) while pages.last.next_cursor
    pages.map { |result| contents(result) }
  end

  describe ".page" do
    it "自分と他人の投稿を新しい順に返す" do
      create_post("古い", at: base - 1.day)
      create_post("新しい", at: base, user: user)

      expect(contents(page)).to eq([ "新しい", "古い" ])
    end

    it "同じ日時なら id の大きい順" do
      create_post("先に作った", at: base)
      create_post("あとで作った", at: base)

      expect(contents(page)).to eq([ "あとで作った", "先に作った" ])
    end

    it "20件ちょうどなら nextCursor はない" do
      20.times { |i| create_post("投稿#{i}", at: base + i) }

      expect(page.posts.size).to eq(20)
      expect(page.next_cursor).to be_nil
    end

    it "マイクロ秒だけ違う投稿がページの境目をまたいでも、抜けや重なりがない" do
      45.times { |i| create_post("投稿#{i}", at: base + Rational(i, 1_000_000)) }

      pages = read_all

      expect(pages.map(&:size)).to eq([ 20, 20, 5 ])
      expect(pages.flatten).to eq(44.downto(0).map { |i| "投稿#{i}" })
    end

    it "まったく同じ日時の投稿がページの境目をまたいでも、抜けや重なりがない" do
      25.times { |i| create_post("投稿#{i}", at: base) }

      expect(read_all.flatten).to eq(24.downto(0).map { |i| "投稿#{i}" })
    end

    it "headCursor は、返したページの一番上の投稿を指す" do
      older = create_post("古い", at: base - 1)
      top = create_post("新しい", at: base)

      expect(page.head_cursor).to eq(PageCursor.encode(t: top.created_at, i: top.id))
      second = page(PageCursor.encode(t: top.created_at, i: top.id))
      expect(second.head_cursor).to eq(PageCursor.encode(t: older.created_at, i: older.id))
    end

    it "投稿がなければ空で、headCursor も nextCursor もない" do
      result = page

      expect(result.posts).to be_empty
      expect(result.head_cursor).to be_nil
      expect(result.next_cursor).to be_nil
    end

    it "見せる相手（Post.visible_to）を通して読む" do
      expect(Post).to receive(:visible_to).with(user).and_call_original

      page
    end
  end

  describe ".new_count" do
    it "目印より新しい、自分以外の投稿を数える" do
      create_post("前から", at: base - 10)
      create_post("一番上", at: base)
      cursor = page.head_cursor
      create_post("新しい他人", at: base + 1)
      create_post("新しい自分", at: base + 2, user: user)

      expect(new_count(cursor)).to eq(1)
    end

    it "目印と同じ日時で、id があとの投稿も数える" do
      create_post("一番上", at: base)
      cursor = page.head_cursor
      create_post("同じ日時", at: base)

      expect(new_count(cursor)).to eq(1)
    end

    it "マイクロ秒だけ新しい投稿も数える" do
      create_post("一番上", at: base)
      cursor = page.head_cursor
      create_post("1マイクロ秒あと", at: base + Rational(1, 1_000_000))

      expect(new_count(cursor)).to eq(1)
    end

    it "目印がなければ（一覧が空だった）、自分以外の全部を数える" do
      create_post("他人", at: base)
      create_post("自分", at: base, user: user)

      expect(new_count(nil)).to eq(1)
    end

    it "100件で数えるのをやめる" do
      rows = ->(count) do
        Array.new(count) { |i| { user_id: other.id, post_type: "normal", content: "投稿", created_at: base + i } }
      end

      Post.insert_all!(rows.call(99))
      expect(new_count(nil)).to eq(99)
      Post.insert_all!(rows.call(1))
      expect(new_count(nil)).to eq(100)
      Post.insert_all!(rows.call(1))
      expect(new_count(nil)).to eq(100)
    end

    it "見せる相手（Post.visible_to）を通して数える" do
      expect(Post).to receive(:visible_to).with(user).and_call_original

      new_count(nil)
    end
  end

  describe "「フォロー中」（tab: \"following\"）" do
    let(:followed) { create(:user) }

    before { create(:follow, follower: user, following: followed) }

    def page(cursor = nil)
      TimelineQuery.page(user: user, position: PageCursor.decode(cursor, t: :time, i: :id), tab: "following")
    end

    def new_count(cursor)
      TimelineQuery.new_count(user: user, position: PageCursor.decode(cursor, t: :time, i: :id), tab: "following")
    end

    it "自分と、フォローしている人の投稿だけ。自分をフォローしているだけの人は出ない" do
      follower = create(:user)
      create(:follow, follower: follower, following: user)
      create_post("自分", at: base, user: user)
      create_post("フォローしている人", at: base + 1, user: followed)
      create_post("フォロワー", at: base + 2, user: follower)
      create_post("知らない人", at: base + 3)

      expect(contents(page)).to eq([ "フォローしている人", "自分" ])
    end

    it "フォローをやめた人の投稿は消える" do
      create_post("フォローしていた人", at: base, user: followed)
      Follow.delete_all

      expect(contents(page)).to be_empty
    end

    it "誰もフォローしていなければ、自分の投稿だけ" do
      Follow.delete_all
      create_post("自分", at: base, user: user)
      create_post("他人", at: base, user: followed)

      expect(contents(page)).to eq([ "自分" ])
    end

    it "フォローしている人がほかの人にフォローされていても、同じ投稿は1回だけ" do
      create(:follow, following: followed)
      create(:follow, follower: followed, following: user)
      create_post("1件", at: base, user: followed)

      expect(contents(page)).to eq([ "1件" ])
    end

    it "マイクロ秒だけ違う投稿がページの境目をまたいでも、抜けや重なりがない" do
      45.times { |i| create_post("投稿#{i}", at: base + Rational(i, 1_000_000), user: i.even? ? user : followed) }

      expect(read_all.flatten).to eq(44.downto(0).map { |i| "投稿#{i}" })
    end

    it "new_count は、自分とフォローしていない人を数えない" do
      create_post("自分", at: base, user: user)
      create_post("フォローしている人", at: base, user: followed)
      create_post("知らない人", at: base)

      expect(new_count(nil)).to eq(1)
    end

    it "見せる相手（Post.visible_to）を通して読み、数える" do
      expect(Post).to receive(:visible_to).with(user).twice.and_call_original

      page
      new_count(nil)
    end
  end

  describe ".by_author（プロフィールの「投稿」タブ）" do
    let(:author) { create(:user) }

    def by_author(cursor = nil, viewer: user)
      TimelineQuery.by_author(viewer: viewer, author: author, position: PageCursor.decode(cursor, t: :time, i: :id))
    end

    it "その人の投稿だけ。見る人やほかの人の投稿は混ざらない" do
      create(:follow, follower: user, following: other)
      create_post("古い", at: base, user: author)
      create_post("新しい", at: base + 1, user: author)
      create_post("見る人", at: base + 2, user: user)
      create_post("フォローしている人", at: base + 3)

      posts, next_cursor = by_author

      expect(posts.map { |item| item.post.content }).to eq([ "新しい", "古い" ])
      expect(next_cursor).to be_nil
    end

    it "20件ちょうどなら nextCursor はない" do
      20.times { |i| create_post("投稿#{i}", at: base + i, user: author) }

      posts, next_cursor = by_author

      expect(posts.size).to eq(20)
      expect(next_cursor).to be_nil
    end

    it "マイクロ秒だけ違う投稿がページの境目をまたいでも、抜けや重なりがない" do
      45.times { |i| create_post("投稿#{i}", at: base + Rational(i, 1_000_000), user: author) }

      pages = [ by_author ]
      pages << by_author(pages.last.last) while pages.last.last

      expect(pages.map { |posts, _| posts.size }).to eq([ 20, 20, 5 ])
      expect(pages.flat_map(&:first).map { |item| item.post.content }).to eq(44.downto(0).map { |i| "投稿#{i}" })
    end

    it "見せる相手（Post.visible_to）を、見る人で通す" do
      expect(Post).to receive(:visible_to).with(user).and_call_original

      by_author
    end
  end
end

RSpec.describe "TimelineQuery のリポスト（#112 受け渡し6）" do
  include RepostHelpers
  include AccountDeletionHelpers
  let(:viewer) { create(:user) }
  let(:author) { create(:user) }

  %w[all following profile].each do |mode|
    it "#{mode} は同じ日時・同じ番号の投稿とリポスト50件を種類で区別し、最後まで抜けず重ならない" do
      create(:follow, follower: viewer, following: author)
      at = Time.utc(2026, 12, 1)
      first_id = [ Post.maximum(:id), Repost.maximum(:id), User.maximum(:id) ].compact.max + 1000
      posts = 25.times.map { |i| create(:post, id: first_id + i, user: author, created_at: at) }
      rows = posts.map { |post| create(:repost, id: post.id, post: post, user: author, created_at: at) }
      expect(rows.map(&:id)).to eq(posts.map(&:id))
      expected = rows.reverse.map { |row| [ "repost", row.post_id ] } +
                 posts.reverse.map { |post| [ "post", post.id ] }
      read = []
      sizes = []
      cursor = nil
      4.times do
        if mode == "profile"
          items, cursor = TimelineQuery.by_author(viewer: viewer, author: author, position: repost_position(cursor))
        else
          page = TimelineQuery.page(user: viewer, tab: mode, position: repost_position(cursor))
          items, cursor = page.items, page.next_cursor
        end
        read.concat(entry_keys(items))
        sizes << items.size
        break unless cursor
        expect(cursor).to be_a(String)
      end
      expect(sizes).to eq([ 20, 20, 10 ])
      expect(cursor).to be_nil
      expect(read).to eq(expected)
      expect(read.uniq).to eq(read)
    end
  end

  %w[all following].each do |tab|
    it "#{tab} のnew_countも日時とidが同じとき種類だけで新旧を区別する" do
      create(:follow, follower: viewer, following: author)
      at = Time.utc(2026, 12, 1)
      post = create(:post, user: author, created_at: at)
      row = create(:repost, id: post.id, post: post, user: author, created_at: at)
      expect(TimelineQuery.new_count(user: viewer, tab: tab,
                                     position: repost_position(PageCursor.encode(t: at, i: post.id)))).to eq(1)
      expect(TimelineQuery.new_count(user: viewer, tab: tab,
                                     position: repost_position(PageCursor.encode(t: at, k: 1, i: row.id)))).to eq(0)
    end
  end

  %w[all following profile].each do |mode|
    it "#{mode} の混在50件を文字列の目印だけで最後まで読み、抜けも重なりもない" do
      create(:follow, follower: viewer, following: author)
      expected = mixed_reposts(author)
      all = []
      sizes = []
      cursor = nil
      4.times do
        if mode == "profile"
          items, cursor = TimelineQuery.by_author(viewer: viewer, author: author, position: repost_position(cursor))
        else
          page = TimelineQuery.page(user: viewer, tab: mode, position: repost_position(cursor))
          items = page.items
          cursor = page.next_cursor
          expect(page.posts).to eq(items.map(&:post))
        end
        all.concat(entry_keys(items))
        sizes << items.size
        break unless cursor
        expect(cursor).to be_a(String)
      end
      expect(cursor).to be_nil
      expect(sizes).to eq([ 20, 20, 10 ])
      expect(all).to eq(expected)
      expect(all.uniq).to eq(all)
    end
  end

  it "同じ元投稿・自分と別の人のリポストもまとめず、フォロー中はした人で絞る" do
    followed = create(:user)
    stranger = create(:user)
    create(:follow, follower: viewer, following: followed)
    target = create(:post, user: viewer, created_at: 2.days.ago)
    [ viewer, followed, stranger ].each { |by| create(:repost, post: target, user: by) }
    all = TimelineQuery.page(user: viewer, tab: "all", position: nil).items
    expect(entry_keys(all)).to contain_exactly([ "post", target.id ], *Array.new(3) { [ "repost", target.id ] })
    following = TimelineQuery.page(user: viewer, tab: "following", position: nil).items
    expect(following.select { |item| item.kind.to_s == "repost" }.map { |item| item.reposted_by.id })
      .to contain_exactly(viewer.id, followed.id)
  end

  %w[stranger member author].each do |role|
    it "承認制のリポストは #{role} のすべて・フォロー中・プロフィール・new_count に出ず、公開行は残る" do
      private_repost_fixture(role)
      expect(Post.visible_to(@private_viewer).exists?(@private_post.id)).to eq(role != "stranger")
      %w[all following].each do |tab|
        page = TimelineQuery.page(user: @private_viewer, tab: tab, position: nil)
        expect(entry_keys(page.items)).to contain_exactly([ "post", @public_post.id ], [ "repost", @public_post.id ])
        expect(TimelineQuery.new_count(user: @private_viewer, tab: tab, position: nil)).to eq(2)
      end
      items, = TimelineQuery.by_author(viewer: @private_viewer, author: @private_actor, position: nil)
      expect(entry_keys(items)).to contain_exactly([ "post", @public_post.id ], [ "repost", @public_post.id ])
      own_items, = TimelineQuery.by_author(viewer: @private_viewer, author: @private_author, position: nil)
      expect(entry_keys(own_items)).to eq(role == "stranger" ? [] : [ [ "post", @private_post.id ] ])
    end
  end

  it "グループタブとグループのページには元の投稿だけが今までどおり出る" do
    group = create(:group, owner: viewer)
    target = create(:post, user: author, group: group)
    create(:repost, post: target, user: author)
    page = TimelineQuery.page(user: viewer, tab: "groups", position: nil)
    expect(entry_keys(page.items)).to eq([ [ "post", target.id ] ])
    posts, cursor = TimelineQuery.by_group(viewer: viewer, group: group, position: nil)
    expect([ posts, cursor ]).to eq([ [ target ], nil ])
    expect(TimelineQuery.new_count(user: viewer, tab: "groups", position: nil)).to eq(1)
  end

  it "new_count は自分がした分を除き、自分の投稿を他人がした分は数える" do
    own = create(:post, user: viewer)
    outside = create(:post, user: author)
    create(:repost, post: outside, user: viewer)
    create(:repost, post: own, user: author)
    expect(TimelineQuery.new_count(user: viewer, position: nil)).to eq(2)
  end

  it "new_count は投稿とリポストを足して100に止める" do
    posts = create_list(:post, 51, user: author)
    create_list(:user, 50).each { |by| create(:repost, post: posts.first, user: by) }
    expect(TimelineQuery.new_count(user: viewer, position: nil)).to eq(100)
  end

  it "同じ日時の投稿の目印よりリポストが新しく、リポストの目印では小さいidと投稿は古い" do
    at = Time.utc(2026, 12, 1)
    post = create(:post, user: author, created_at: at)
    first = create(:repost, post: post, user: author, created_at: at)
    second = create(:repost, post: post, created_at: at)
    old_position = repost_position(PageCursor.encode(t: at, i: post.id))
    expect(TimelineQuery.new_count(user: viewer, position: old_position)).to eq(2)
    position = repost_position(PageCursor.encode(t: at, k: 1, i: first.id))
    expect(TimelineQuery.new_count(user: viewer, position: position)).to eq(1)
    expect(entry_keys(TimelineQuery.page(user: viewer, position: position).items)).to eq([ [ "post", post.id ] ])
    position = repost_position(PageCursor.encode(t: at, k: 1, i: second.id))
    expect(entry_keys(TimelineQuery.page(user: viewer, position: position).items))
      .to eq([ [ "repost", post.id ], [ "post", post.id ] ])
  end

  %w[post user policy].product(%w[all profile]).each do |change, mode|
    it "#{mode} は候補を読む途中の #{change} の消失・変更を捨て、捨てる前の20件目の目印を保つ" do
      group = create(:group)
      posts = create_list(:post, 21, user: viewer, group: group)
      rows = posts.map { |post| create(:repost, post: post, user: author, created_at: 1.day.ago) }
      anchor = rows.reverse[19]
      fired = false
      hook = sql_hook(/\ASELECT .*`reposts`.*LIMIT/m, on: :finish) do
        next if fired
        fired = true
        case change
        when "post" then Post.where(id: rows.last.post_id).delete_all
        when "user" then User.where(id: author.id).delete_all
        when "policy" then Group.where(id: group.id).update_all(join_policy: "approval")
        end
      end
      result = nil
      with_sql_hook(hook) do
        if mode == "profile"
          result = TimelineQuery.by_author(viewer: viewer, author: author, position: nil)
        else
          page = TimelineQuery.page(user: viewer, position: nil)
          result = [ page.items, page.next_cursor ]
        end
      end
      expect(fired).to be(true)
      items, cursor = result
      expect(cursor).to eq(PageCursor.encode(t: anchor.created_at, k: 1, i: anchor.id))
      expect(entry_keys(items)).to eq(change == "post" ? rows.reverse[1...20].map { |r| [ "repost", r.post_id ] } : [])
    end
  end

  it "フォロー中のリポストも follows を起点に JOIN し IN で全件をたどらない" do
    create(:follow, follower: viewer, following: author)
    create(:repost, user: author)
    sql = recorded_sql { TimelineQuery.page(user: viewer, tab: "following", position: nil) }
    candidate = sql.find { |query| query.match?(/SELECT .*`reposts`.*LIMIT/m) }
    expect(candidate).to be_present
    expect(candidate).to match(/FROM follows WHERE follower_id.*UNION ALL SELECT.*JOIN/m)
    expect(candidate).not_to match(/\bIN\s*\(\s*SELECT/i)
  end
end

RSpec.describe TimelineQuery, "グループの一覧と数" do
  include GroupPostsHelpers
  let(:viewer) { create(:user) }
  let(:author) { create(:user) }
  let(:group) { create(:group, :approval) }
  before do
    create(:group_membership, group: group, user: viewer)
    create(:follow, follower: viewer, following: author)
  end

  it "groups は参加中だけ。外・承認待ち・抜けたグループの自分の投稿は入らない" do
    open_group = create(:group)
    create(:group_membership, group: open_group, user: viewer)
    accepted = [ create(:post, group: group, user: author), create(:post, group: open_group, user: author) ]
    pending = create(:group, :approval)
    create(:group_membership, :pending, group: pending, user: viewer)
    create(:post, group: pending, user: author)
    create(:post, group: create(:group), user: viewer)
    create(:post, user: author)

    page = described_class.page(user: viewer, position: nil, tab: "groups")

    expect(page.posts).to eq(accepted.reverse)
    expect(page.head_cursor).to eq(accepted.last.reload.cursor)
    expect(described_class.new_count(user: viewer, position: nil, tab: "groups")).to eq(2)
  end

  %w[all following].each do |tab|
    it "#{tab} は誰でも入れるグループも承認制も、一覧と数の両方から除く" do
      create(:post, group: group, user: author)
      create(:post, group: create(:group), user: author)
      outside = create(:post, user: author)
      expect(described_class.page(user: viewer, position: nil, tab: tab).posts).to eq([ outside ])
      expect(described_class.new_count(user: viewer, position: nil, tab: tab)).to eq(1)
    end
  end

  it "groups は退会直後に自分も他人も消え、在籍中は抜けた投稿者の投稿も見える" do
    mine = create(:post, group: group, user: viewer)
    others = create(:post, group: group, user: author)
    expect(described_class.page(user: viewer, position: nil, tab: "groups").posts).to eq([ others, mine ])
    GroupMembership.where(group: group, user: viewer).delete_all
    expect(described_class.page(user: viewer, position: nil, tab: "groups").posts).to be_empty
    expect(described_class.new_count(user: viewer, position: nil, tab: "groups")).to eq(0)
  end

  it "groups の20件の境目は同じ日時でも重複しない" do
    rows = create_list(:post, 21, group: group, user: author, created_at: 1.day.ago.change(usec: 0))
    first = described_class.page(user: viewer, position: nil, tab: "groups")
    expect(first.posts.size).to eq(20)
    position = PageCursor.decode(first.next_cursor, t: :time, i: :id)
    second = described_class.page(user: viewer, position: position, tab: "groups")
    expect(first.posts + second.posts).to eq(rows.reverse)
    expect(second.next_cursor).to be_nil
  end

  it "groups の数は目印より新しい他人だけを数え、100で止まる" do
    anchor = create(:post, group: group, user: author, created_at: 1.day.ago)
    create(:post, group: group, user: viewer)
    create_list(:post, 101, group: group, user: author)
    position = { t: anchor.created_at, i: anchor.id }
    expect(described_class.new_count(user: viewer, position: position, tab: "groups")).to eq(100)
  end

  it "by_group はそのグループだけを投稿日時の逆順に返す" do
    rows = create_list(:post, 21, group: group, user: author, created_at: 1.day.ago.change(usec: 0))
    create(:post, group: create(:group), user: author)
    first, cursor = described_class.by_group(viewer: viewer, group: group, position: nil)
    expect(first.size).to eq(20)
    rest, last = described_class.by_group(viewer: viewer, group: group, position: PageCursor.decode(cursor, t: :time, i: :id))
    expect(first + rest).to eq(rows.reverse)
    expect(last).to be_nil
  end

  it "groups の実際の SQL の EXPLAIN に group_id・created_at・id の索引が出る" do
    create(:post, group: group, user: author)
    queries = recorded_sql { described_class.page(user: viewer, position: nil, tab: "groups") }
    sql = queries.find { |query| query.match?(/SELECT .*FROM `posts`/i) }
    index = ActiveRecord::Base.connection.indexes(:posts).find { |item| item.columns == %w[group_id created_at id] }
    expect(index).to be_present
    plan = ActiveRecord::Base.connection.select_all("EXPLAIN #{sql}").to_a
    expect(plan.flat_map { |row| [ row["possible_keys"], row["key"] ] }.compact.join(",")).to include(index.name)
  end
end
