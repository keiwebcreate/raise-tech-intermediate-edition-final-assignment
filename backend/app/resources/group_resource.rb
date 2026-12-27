# Group（detailed-design.md 3.6）。承認制でも、この項目は誰にでも返す（features.md 2.1）。
# params は stats（GroupStats）
class GroupResource
  include Alba::Resource

  transform_keys :lower_camel
  attributes :id, :name, :description, :join_policy
  # 渡し忘れたら、黙って 0 を返さずに失敗させる（fetch）
  attribute(:member_count) { |group| params.fetch(:stats).member_count(group.id) }
  one :owner, resource: UserSummaryResource
  attribute(:my_status) { |group| params.fetch(:stats).my_status(group) }
  attributes :created_at
end
