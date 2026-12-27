# 中身（メンバーの一覧・投稿・イベント）を読むグループを探す（group.md 7章）。
# ないグループは 404、承認制でメンバーでなければ 409。目印の 400 は、呼ぶ側が先に確かめる
class ReadableGroup
  def self.find!(user:, group_id:)
    group = Group.find_by(id: group_id) or raise ApiError.group_not_found
    raise ApiError.group_members_only unless group.contents_visible_to?(user)

    group
  end
end
