# イベントの投稿を、イベントの順に読む（自分のイベントと、本のページの「イベント」タブ。グループのタブでも使う）。
# posts は「どの投稿を対象にするか」の Post の範囲。呼ぶ側で Post.visible_to を通しておく（N-25）。
# now は、終わったかを決める時刻。position は { t: starts_at, i: イベントの id }（目印の中身）か nil
module EventPage
  # これから・開催中（中止していない・終了の前）。開始が近い順
  def self.unfinished(posts, now:, position:, limit:)
    scope = joined(posts).where(events: { canceled_at: nil }).where(column(:ends_at).gt(now))
    if position
      scope = scope.where(column(:starts_at).gt(position[:t])
                                            .or(column(:starts_at).eq(position[:t]).and(column(:id).gt(position[:i]))))
    end
    scope.order(column(:starts_at).asc, column(:id).asc).limit(limit).to_a
  end

  # 終わった・中止。開始が新しい順
  def self.finished(posts, now:, position:, limit:)
    scope = joined(posts).where(column(:canceled_at).not_eq(nil).or(column(:ends_at).lteq(now)))
    if position
      scope = scope.where(column(:starts_at).lt(position[:t])
                                            .or(column(:starts_at).eq(position[:t]).and(column(:id).lt(position[:i]))))
    end
    scope.order(column(:starts_at).desc, column(:id).desc).limit(limit).to_a
  end

  # 上の2つを続けて20件ずつ（detailed-design.md 2.6 の「2つの区切りがある一覧」）。
  # 目印は { s: 1（これから）か 2（終わった）, t:, i: }。[ 投稿の並び, nextCursor ] を返す
  def self.sections(posts, cursor:)
    section, position = read_cursor(cursor)
    now = Time.current

    rows = section == 2 ? [] : unfinished(posts, now: now, position: position, limit: PageCursor::FETCH_SIZE)
    rows = rows.map { |post| [ 1, post ] }
    # 1つ目が足りなければ、同じページの残りを2つ目の最初から埋める
    if rows.size < PageCursor::FETCH_SIZE
      rest = finished(posts, now: now, position: (position if section == 2), limit: PageCursor::FETCH_SIZE - rows.size)
      rows += rest.map { |post| [ 2, post ] }
    end

    page, next_cursor = PageCursor.paginate(rows) { |(number, post)| { s: number, **position_of(post) } }
    [ page.map(&:last), next_cursor ]
  end

  # [ どちらの区切りか, 区切りの中の位置 ]。目印がなければ [ nil, nil ]。読めなければ 400
  def self.read_cursor(cursor)
    section = PageCursor.decode(cursor, s: :section)&.fetch(:s)
    return [ nil, nil ] unless section

    [ section, PageCursor.decode(cursor, t: :time, i: :id) ]
  end

  # この投稿のイベントの位置
  def self.position_of(post)
    { t: post.event.starts_at, i: post.event.id }
  end

  # includes だと1つの大きな SQL になるので preload にする
  def self.joined(posts)
    posts.joins(:event).preload(:user, :book, :media, :event)
  end

  def self.column(name)
    Event.arel_table[name]
  end
  private_class_method :joined, :column
end
