# 承認待ちの一覧（group.md 4.5・7.3）。申請した順に20件ずつ。行は申請のたびに新しくできるので、id の順が申請した順
class GroupJoinRequestList
  # 400（目印）→ 404（グループ。管理者でなければ、ないのと同じ。N-24）の順に確かめる。
  # [ 承認待ちの行の並び, nextCursor ] を返す
  def self.call(owner:, group_id:, cursor:)
    position = PageCursor.decode(cursor, i: :id)
    group = Group.find_by(id: group_id, owner_id: owner.id) or raise ApiError.group_not_found

    # joined_at はいつも NULL だが、条件に付けると索引の順のまま読める
    scope = GroupMembership.where(group_id: group.id, status: "pending", joined_at: nil)
    scope = scope.where("group_memberships.id > ?", position[:i]) if position
    rows = scope.includes(:user).order(id: :asc).limit(PageCursor::FETCH_SIZE).to_a

    PageCursor.paginate(rows) { |last| { i: last.id } }
  end
end
