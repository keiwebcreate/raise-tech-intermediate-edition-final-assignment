# タイムラインの3つのタブ、プロフィールの「投稿」タブ、グループのページの「投稿」タブ
# （timeline.md・profile.md・group.md、detailed-design.md 5.4）。
# 「すべて」「フォロー中」はグループの外の投稿とリポスト、プロフィールはその人の投稿とリポスト。
# グループの中の一覧は投稿だけ
class TimelineQuery
  # 「新しい投稿」はここまで数えてやめる（画面は「100件以上」と出す）
  NEW_COUNT_MAX = 100
  # フォローしている人と自分。follows から始めると、人ごとに索引 (user_id, created_at, id) を使える（detailed-design.md 5.4）
  FOLLOWED = <<~SQL.squish.freeze
    JOIN (SELECT following_id AS uid FROM follows WHERE follower_id = :me
          UNION ALL SELECT :me) f ON f.uid =
  SQL
  FOLLOWED_POSTS = "#{FOLLOWED} posts.user_id".freeze
  FOLLOWED_REPOSTS = "#{FOLLOWED} reposts.user_id".freeze
  # いま参加中のグループ。IN でなく join にして、グループごとに索引 (group_id, created_at, id) を使えるようにする
  JOINED_GROUPS = <<~SQL.squish.freeze
    JOIN group_memberships mine
      ON mine.group_id = posts.group_id AND mine.user_id = :me AND mine.status = 'member'
  SQL

  # 一覧の1件（TimelineItem）。kind は "post" か "repost"。reposted_by・reposted_at はリポストだけ
  TimelineEntry = Data.define(:kind, :post, :reposted_by, :reposted_at)

  # 混ぜて並べるときの1行（中身を読む前の、日時と id だけ）。post_id は中の投稿
  Candidate = Data.define(:at, :kind, :id, :post_id) do
    def order_key
      [ at, kind, id ]
    end

    # 目印の中身。投稿の行には k を入れない
    def position
      kind == Post::TIMELINE_KIND ? { t: at, i: id } : { t: at, k: kind, i: id }
    end
  end
  private_constant :Candidate

  # head_cursor は、返したページの一番上の行の目印（画面が「新しい投稿の数」を聞くのに使う）
  Page = Data.define(:items, :next_cursor, :head_cursor) do
    # 中の投稿（数などをまとめて読むのに使う。同じ投稿が2回入ることもある）
    def posts
      items.map(&:post)
    end
  end

  # position は { t:, i:, k: }（続きの目印の中身）か nil。tab は "following"（フォロー中）・"groups"（グループ）・ほかは「すべて」
  def self.page(user:, position:, tab: nil)
    visible = Post.visible_to(user)
    posts, reposts = sources(visible, user, tab)
    rows, next_cursor = read_rows(posts, reposts, position)

    Page.new(items: entries(visible, rows), next_cursor: next_cursor,
             head_cursor: rows.first && PageCursor.encode(rows.first.position))
  end

  # プロフィールの「投稿」タブ（author の投稿とリポストを、viewer が見てよいものだけ）。[ 一覧の並び, nextCursor ] を返す
  def self.by_author(viewer:, author:, position:)
    visible = Post.visible_to(viewer)
    reposts = reposts_of(Repost.where(user_id: author.id), visible)
    rows, next_cursor = read_rows(visible.where(user_id: author.id), reposts, position)

    [ entries(visible, rows), next_cursor ]
  end

  # グループのページの「投稿」タブ。[ 投稿の並び, nextCursor ] を返す。
  # group は、呼ぶ側で見てよいかを確かめたもの（ReadableGroup）
  def self.by_group(viewer:, group:, position:)
    scope = Post.visible_to(viewer).where(group_id: group.id)
    scope = scope.older_than(position) if position
    rows = scope.includes(Post::CARD_ASSOCIATIONS).newest_first.limit(PageCursor::FETCH_SIZE).to_a
    PageCursor.paginate(rows) { |last| { t: last.created_at, i: last.id } }
  end

  # position（一覧の一番上の位置）より新しい、ほかの人の投稿とリポストの数。position がなければ全部を数える
  def self.new_count(user:, position:, tab: nil)
    total = sources(Post.visible_to(user), user, tab).compact.sum do |scope|
      others = scope.where.not(user_id: user.id)
      others = others.newer_than(position) if position
      others.limit(NEW_COUNT_MAX).count
    end
    [ total, NEW_COUNT_MAX ].min
  end

  # タブの [ 投稿の範囲, リポストの範囲 ]。リポストを出さないタブは nil
  def self.sources(visible, user, tab)
    return [ join_me(visible, JOINED_GROUPS, user), nil ] if tab == "groups"

    outside = visible.where(group_id: nil)
    return [ outside, reposts_of(Repost.all, visible) ] unless tab == "following"

    [ join_me(outside, FOLLOWED_POSTS, user), reposts_of(join_me(Repost.all, FOLLOWED_REPOSTS, user), visible) ]
  end

  # リポストの行は、元の投稿が、見てよいもので、グループの外か誰でも入れるグループのものだけ
  def self.reposts_of(scope, visible)
    scope.joins(:post).merge(visible.repostable)
  end

  # SQL の :me に、見ている人の id を入れてつなぐ
  def self.join_me(scope, sql, user)
    scope.joins(Post.sanitize_sql_array([ sql, { me: user.id } ]))
  end

  # 投稿とリポストを、別々に1ページ分（と、次があるかを見る1件）読んで、新しい順に混ぜる。
  # [ 出す行, nextCursor ] を返す
  def self.read_rows(posts, reposts, position)
    rows = candidates(posts, position)
    rows += candidates(reposts, position) if reposts
    rows = rows.sort_by(&:order_key).reverse.first(PageCursor::FETCH_SIZE)
    PageCursor.paginate(rows, &:position)
  end

  # 日時と id だけを読む
  def self.candidates(scope, position)
    columns = scope.klass == Repost ? %i[created_at id post_id] : %i[created_at id]
    scope = scope.older_than(position) if position
    scope.newest_first.limit(PageCursor::FETCH_SIZE).pluck(*columns).map do |at, id, post_id|
      Candidate.new(at: at, kind: scope.klass::TIMELINE_KIND, id: id, post_id: post_id || id)
    end
  end

  # 出す行の中身をまとめて読む。2つの SQL の間に消えた投稿・人の行は捨てる。
  # リポストは、もう一度 reposts_of で絞る（間に承認制へ変わることがある）
  def self.entries(visible, rows)
    posts = visible.where(id: rows.map(&:post_id)).includes(Post::CARD_ASSOCIATIONS).index_by(&:id)
    repost_ids = rows.filter_map { |row| row.id if row.kind == Repost::TIMELINE_KIND }
    reposts = reposts_of(Repost.where(id: repost_ids), visible).includes(:user).index_by(&:id)

    rows.filter_map do |row|
      post = posts[row.post_id]
      next unless post&.user

      if row.kind == Post::TIMELINE_KIND
        TimelineEntry.new(kind: "post", post: post, reposted_by: nil, reposted_at: nil)
      elsif (repost = reposts[row.id])&.user
        TimelineEntry.new(kind: "repost", post: post, reposted_by: repost.user, reposted_at: repost.created_at)
      end
    end
  end
  private_class_method :sources, :reposts_of, :join_me, :read_rows, :candidates, :entries
end
