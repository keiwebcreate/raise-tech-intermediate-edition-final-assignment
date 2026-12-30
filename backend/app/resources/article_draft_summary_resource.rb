# 下書きの一覧の1件。本文の blocks は返さない
class ArticleDraftSummaryResource
  include Alba::Resource

  transform_keys :lower_camel
  attributes :id, :title, :excerpt, :updated_at
end
