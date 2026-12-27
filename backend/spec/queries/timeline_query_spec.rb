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
