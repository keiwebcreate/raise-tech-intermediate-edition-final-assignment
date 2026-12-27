# 投稿やイベントを出せるグループ（group.md 7章）。参加中の全部を名前の順に（ページ分けはしない）
class PostableGroups
  def self.call(user:)
    joined = GroupMembership.where(user_id: user.id, status: "member")
    Group.where(id: joined.select(:group_id)).order(:name_normalized, :id).to_a
  end
end
