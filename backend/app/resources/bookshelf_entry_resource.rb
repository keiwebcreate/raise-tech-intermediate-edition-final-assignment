# BookshelfEntry（本棚の記録。detailed-design.md 3.2）
class BookshelfEntryResource
  include Alba::Resource

  transform_keys :lower_camel
  attributes :id
  one :book, resource: BookResource
  attributes :status, :rating, :review, :is_public
  # 自分で付けた表紙の期限付き URL（なければ null）。この記録を見られる人にだけ返る（N-25）
  attribute(:cover_url) { |entry| entry.cover_image_key && MediaStorage.url(entry.cover_image_key) }
  attributes :finished_at, :created_at, :updated_at
end
