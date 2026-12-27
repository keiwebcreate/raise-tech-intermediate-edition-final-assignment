# グループを作る（group.md 4.1）。作った人は管理者で、メンバーの行も持つ
class GroupCreator
  # attributes は name・description・join_policy（送られたものだけ）
  def self.call(user:, attributes:)
    Group.transaction do
      # 送られなかった参加方法は、初期値（open）にせず、入力の誤りにする
      group = Group.create!(**attributes, join_policy: attributes[:join_policy], owner: user)
      GroupMembership.create!(group: group, user: user, status: "member", joined_at: Time.current)
      group
    end
  end
end
