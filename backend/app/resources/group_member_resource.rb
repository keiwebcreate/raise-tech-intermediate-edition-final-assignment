# GroupMember（detailed-design.md 3.6）。元はメンバーの行。
# params は viewer・follow_status（UserListItemResource に渡る）
class GroupMemberResource
  include Alba::Resource

  transform_keys :lower_camel
  one :user, resource: UserListItemResource
  attributes :joined_at
  attribute(:is_owner) { |membership| membership.user_id == membership.group.owner_id }
end
