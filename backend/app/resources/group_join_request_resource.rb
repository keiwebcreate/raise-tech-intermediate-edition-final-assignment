# GroupJoinRequest（detailed-design.md 3.7）。元は承認待ちの行。
# params は viewer・follow_status（UserListItemResource に渡る）
class GroupJoinRequestResource
  include Alba::Resource

  transform_keys :lower_camel
  one :user, resource: UserListItemResource
  attribute(:requested_at, &:created_at)
end
