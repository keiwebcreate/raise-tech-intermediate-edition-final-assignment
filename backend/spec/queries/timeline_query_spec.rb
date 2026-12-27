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

      expect(posts.map(&:content)).to eq([ "新しい", "古い" ])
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
      expect(pages.flat_map(&:first).map(&:content)).to eq(44.downto(0).map { |i| "投稿#{i}" })
    end

    it "見せる相手（Post.visible_to）を、見る人で通す" do
      expect(Post).to receive(:visible_to).with(user).and_call_original

      by_author
    end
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
