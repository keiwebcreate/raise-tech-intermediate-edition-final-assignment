# BookshelfEntry（本棚の記録。detailed-design.md 3.2）
class BookshelfEntryResource
  include Alba::Resource

  transform_keys :lower_camel
  attributes :id
  one :book, resource: BookResource
  attributes :status, :rating, :review, :is_public
  # 表紙の機能（BK-09）ができるまで null
  attribute(:cover_url) { nil }
  attributes :finished_at, :created_at, :updated_at
end
