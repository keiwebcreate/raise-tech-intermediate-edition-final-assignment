# untilId までの自分の未読を、まとめて既読にする（NT-04。notification.md 7章）
class NotificationReader
  # 既読にした日時を返す。until_id は画面が一覧の1ページ目で見た、一番新しい通知の id
  def self.call(user:, until_id:)
    raise ApiError.bad_request unless until_id.is_a?(Integer) && until_id.between?(1, PageCursor::MAX_ID)

    # DB と返事に同じ日時を使う（画面は、あとで一覧に出る readAt と比べる）
    read_at = Time.current.floor(6)
    Notification.transaction(isolation: :read_committed) do
      # ほかの処理が触っている行は、待たずに飛ばす（コメントの連鎖削除と待ち合わないように）。
      # 飛ばした行は未読のまま残り、次に開いたときに既読になる
      ids = Notification.where(recipient_id: user.id, read_at: nil, id: ..until_id)
                        .lock("FOR UPDATE SKIP LOCKED").pluck(:id)
      Notification.where(id: ids).update_all(read_at: read_at)
    end
    read_at
  end
end
