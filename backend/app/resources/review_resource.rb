# Review（本のページの「感想」。detailed-design.md 3.2）
class ReviewResource
  include Alba::Resource

  transform_keys :lower_camel
  one :user, resource: UserSummaryResource
  attributes :rating, :review, :updated_at
end
