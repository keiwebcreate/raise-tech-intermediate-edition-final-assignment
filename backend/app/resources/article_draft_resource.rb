# ArticleDraft（下書きの詳細。作る・保存の返事も同じ。detailed-design.md 3.5）
class ArticleDraftResource
  include Alba::Resource

  transform_keys :lower_camel
  attributes :id, :title
  attribute(:header_image) do |draft|
    draft.header_image_key && { key: draft.header_image_key, url: MediaStorage.url(draft.header_image_key) }
  end
  attribute(:blocks) { |draft| ArticleBlockJson.with_urls(draft.blocks) }
  attribute(:group) { |draft| draft.group && GroupOptionResource.new(draft.group).to_h }
  attribute(:book) { |draft| draft.book && BookResource.new(draft.book).to_h }
  attributes :created_at, :updated_at
end
