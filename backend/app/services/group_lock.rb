# グループの行を排他ロックする（database-design.md 6.1 の7）。参加・退会・管理者の操作は、ここで1つずつ順番になる。
# ロックの順は グループ → 投稿 → イベント → 申し込み。
# ★行のロックを、トランザクションの最初の読み取りにする。先にふつうに読むと、ロックのあとも古い状態が見える。
# 退会でイベントの申し込みを触るので、READ COMMITTED にする（同じ章の6）。
# いちばん外側で呼ぶ（ほかのトランザクションの中から呼ぶと TransactionIsolationError）
class GroupLock
  # owner を渡すと、その人が管理者のグループだけ。ロックした Group を渡して、ブロックの値を返す
  def self.call(group_id:, owner: nil)
    Group.transaction(isolation: :read_committed) do
      # 管理者でない人には、グループがないのと同じに見せる（N-24）
      scope = owner ? Group.where(owner_id: owner.id) : Group.all
      group = scope.lock.find_by(id: group_id) or raise ApiError.group_not_found
      yield group
    end
  end
end
