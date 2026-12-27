# グループのメンバーの一覧（group.md 4.3・7章）。参加した順に20件ずつ。
# 管理者の行はグループと一緒にでき、管理者は退会できないので、いつも一番上になる
class GroupMemberList
  # 400（目印）→ 404（グループ）→ 409（承認制でメンバーでない）の順に確かめる。
  # [ メンバーの行の並び, nextCursor ] を返す
  def self.call(user:, group_id:, cursor:)
    position = PageCursor.decode(cursor, t: :time, i: :id)
    group = ReadableGroup.find!(user: user, group_id: group_id)

    scope = GroupMembership.where(group_id: group.id, status: "member")
    scope = scope.where(later_than(position)) if position
    rows = scope.includes(:user).order(joined_at: :asc, id: :asc).limit(PageCursor::FETCH_SIZE).to_a
    # もう読んであるグループを行に入れる。返事を作るときに読み直すと、その間に消えたグループで 500 になる
    rows.each { |row| row.group = group }

    PageCursor.paginate(rows) { |last| { t: last.joined_at, i: last.id } }
  end

  def self.later_than(position)
    table = GroupMembership.arel_table
    table[:joined_at].gt(position[:t]).or(table[:joined_at].eq(position[:t]).and(table[:id].gt(position[:i])))
  end
  private_class_method :later_than
end
