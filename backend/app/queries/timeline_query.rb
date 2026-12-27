# タイムラインの「すべて」（timeline.md、detailed-design.md 5.4）。今は投稿だけ。
# グループを作るときに「グループの外の投稿」に絞り、リポストを作るときに UNION ALL と目印の種類（k）を足す
class TimelineQuery
  # 「新しい投稿」はここまで数えてやめる（画面は「100件以上」と出す）
  NEW_COUNT_MAX = 100

  # head_cursor は、返したページの一番上の投稿の目印（画面が「新しい投稿の数」を聞くのに使う）
  Page = Data.define(:posts, :next_cursor, :head_cursor)

  # position は { t:, i: }（続きの目印の中身）か nil
  def self.page(user:, position:)
    scope = Post.visible_to(user)
    scope = scope.older_than(position) if position
    rows = scope.includes(:user, :book, :media).newest_first.limit(PageCursor::FETCH_SIZE).to_a
    posts, next_cursor = PageCursor.paginate(rows) { |last| { t: last.created_at, i: last.id } }

    Page.new(posts: posts, next_cursor: next_cursor, head_cursor: posts.first&.cursor)
  end

  # position（一覧の一番上の位置）より新しい、自分以外の投稿の数。position がなければ全部を数える
  def self.new_count(user:, position:)
    scope = Post.visible_to(user).where.not(user_id: user.id)
    scope = scope.newer_than(position) if position
    scope.limit(NEW_COUNT_MAX).count
  end
end
