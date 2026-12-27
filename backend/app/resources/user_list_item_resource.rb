# UserListItem（フォローのボタンを出す所の形。detailed-design.md 3.1）。
# params は viewer（見ている人）と follow_status（FollowStatus）
class UserListItemResource < UserSummaryResource
  attribute(:is_me) { |user| user.id == params[:viewer].id }
  attribute(:following) { |user| params[:follow_status].following?(user.id) }
  attribute(:followed_by) { |user| params[:follow_status].followed_by?(user.id) }
  attributes :bio
end
