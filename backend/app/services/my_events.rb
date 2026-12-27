# 自分のイベント（event.md 4.10・7.2）。3つのタブを20件ずつ
class MyEvents
  TABS = %w[upcoming hosting past].freeze

  # 自分が開いたイベントの投稿と、参加者だったイベントの投稿（開催者は申し込めないので、重ならない）。
  # OR や IN (… UNION …) にすると全部のイベントを読むので、小さい表をつなぐ
  PAST = <<~SQL.squish.freeze
    JOIN (SELECT id AS post_id FROM posts WHERE user_id = :me AND post_type = 'event'
          UNION ALL
          SELECT e.post_id FROM event_participations p JOIN events e ON e.id = p.event_id
          WHERE p.user_id = :me AND p.status = 'participating') mine ON mine.post_id = posts.id
  SQL

  # tab は TABS のどれか。[ 投稿の並び, nextCursor ] を返す
  def self.call(user:, tab:, cursor:)
    position = PageCursor.decode(cursor, t: :time, i: :id)
    rows = read(user, tab, now: Time.current, position: position, limit: PageCursor::FETCH_SIZE)

    PageCursor.paginate(rows) { |last| EventPage.position_of(last) }
  end

  def self.read(user, tab, **page)
    posts = Post.visible_to(user)
    case tab
    when "upcoming" # 参加とキャンセル待ちの両方
      mine = EventParticipation.where(user_id: user.id).select(:event_id)
      EventPage.unfinished(posts.where(events: { id: mine }), **page)
    when "hosting"
      EventPage.unfinished(posts.where(user_id: user.id), **page)
    else
      EventPage.finished(posts.joins(Post.sanitize_sql_array([ PAST, { me: user.id } ])), **page)
    end
  end
  private_class_method :read
end
