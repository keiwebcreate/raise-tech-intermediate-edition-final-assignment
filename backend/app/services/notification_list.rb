# 自分あての通知の一覧（NT-03）。新しい順（id の大きい順）に20件ずつ。90日より古いものは出さない。
# 読むだけで、既読にはしない
class NotificationList
  # cursor は前の返事の nextCursor か nil。[ 通知の並び, nextCursor ] を返す
  def self.call(user:, cursor:)
    position = PageCursor.decode(cursor, i: :id)

    scope = Notification.where(recipient_id: user.id).recent(Time.current)
    scope = scope.where(id: ...position[:i]) if position
    rows = scope.includes(:actor).order(id: :desc).limit(PageCursor::FETCH_SIZE).to_a

    PageCursor.paginate(rows) { |last| { i: last.id } }
  end
end
