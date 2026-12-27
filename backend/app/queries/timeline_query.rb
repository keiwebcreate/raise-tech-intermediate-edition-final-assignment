# タイムラインの3つのタブ、プロフィールの「投稿」タブ、グループのページの「投稿」タブ
# （timeline.md・profile.md・group.md、detailed-design.md 5.4）。今は投稿だけ。
# 「すべて」「フォロー中」はグループの外の投稿だけ。リポストを作るときに UNION ALL と目印の種類（k）を足す
class TimelineQuery
  # 「新しい投稿」はここまで数えてやめる（画面は「100件以上」と出す）
  NEW_COUNT_MAX = 100
  # フォローしている人と自分。follows から始めると、人ごとに索引 (user_id, created_at, id) を使える（detailed-design.md 5.4）
  FOLLOWED = <<~SQL.squish.freeze
    JOIN (SELECT following_id AS uid FROM follows WHERE follower_id = :me
          UNION ALL SELECT :me) f ON f.uid = posts.user_id
  SQL
  # いま参加中のグループ。IN でなく join にして、グループごとに索引 (group_id, created_at, id) を使えるようにする
  JOINED_GROUPS = <<~SQL.squish.freeze
    JOIN group_memberships mine
      ON mine.group_id = posts.group_id AND mine.user_id = :me AND mine.status = 'member'
  SQL

  # head_cursor は、返したページの一番上の投稿の目印（画面が「新しい投稿の数」を聞くのに使う）
  Page = Data.define(:posts, :next_cursor, :head_cursor)

  # position は { t:, i: }（続きの目印の中身）か nil。tab は "following"（フォロー中）・"groups"（グループ）・ほかは「すべて」
  def self.page(user:, position:, tab: nil)
    posts, next_cursor = read_page(base_scope(user, tab), position)

    Page.new(posts: posts, next_cursor: next_cursor, head_cursor: posts.first&.cursor)
  end

  # プロフィールの「投稿」タブ（author の投稿を、viewer が見てよいものだけ）。[ 投稿の並び, nextCursor ] を返す
  def self.by_author(viewer:, author:, position:)
    read_page(Post.visible_to(viewer).where(user_id: author.id), position)
  end

  # グループのページの「投稿」タブ。[ 投稿の並び, nextCursor ] を返す。
  # group は、呼ぶ側で見てよいかを確かめたもの（ReadableGroup）
  def self.by_group(viewer:, group:, position:)
    read_page(Post.visible_to(viewer).where(group_id: group.id), position)
  end

  # position（一覧の一番上の位置）より新しい、自分以外の投稿の数。position がなければ全部を数える
  def self.new_count(user:, position:, tab: nil)
    scope = base_scope(user, tab).where.not(user_id: user.id)
    scope = scope.newer_than(position) if position
    scope.limit(NEW_COUNT_MAX).count
  end

  def self.base_scope(user, tab)
    scope = Post.visible_to(user)
    return join_me(scope, JOINED_GROUPS, user) if tab == "groups"

    outside = scope.where(group_id: nil)
    tab == "following" ? join_me(outside, FOLLOWED, user) : outside
  end

  # SQL の :me に、見ている人の id を入れてつなぐ
  def self.join_me(scope, sql, user)
    scope.joins(Post.sanitize_sql_array([ sql, { me: user.id } ]))
  end
  private_class_method :base_scope, :join_me

  # 続きの位置（position）から、新しい順に1ページ分を読む
  def self.read_page(scope, position)
    scope = scope.older_than(position) if position
    rows = scope.includes(Post::CARD_ASSOCIATIONS).newest_first.limit(PageCursor::FETCH_SIZE).to_a
    PageCursor.paginate(rows) { |last| { t: last.created_at, i: last.id } }
  end
  private_class_method :read_page
end
