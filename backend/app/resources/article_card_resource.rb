# ArticleCard（一覧の記事のカード）。blocks は読まない（Post の article_card を渡す）
class ArticleCardResource
  include Alba::Resource

  transform_keys :lower_camel
  attributes :title
  attribute(:header_image_url) { |article| article.header_image_key && MediaStorage.url(article.header_image_key) }
  attributes :excerpt, :reading_minutes
end
