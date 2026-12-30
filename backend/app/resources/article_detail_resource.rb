# ArticleDetail（投稿の詳細の記事）。カードに、直すときに要るキーと全文を足す
class ArticleDetailResource < ArticleCardResource
  attributes :header_image_key
  attribute(:blocks) { |article| ArticleBlockJson.with_urls(article.blocks) }
end
