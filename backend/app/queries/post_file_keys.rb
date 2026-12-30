# 投稿と一緒に消える S3 のファイルのキー（database-design.md 7章）。投稿の画像・動画と、記事の画像。
# 行は DB の連鎖削除で消えるので、投稿の行をロックしたあと・消す前に呼ぶ
module PostFileKeys
  # 記事の blocks は大きいので、この件数ずつ読む
  ARTICLE_BATCH_SIZE = 100

  def self.for(post_ids)
    keys = PostMedium.where(post_id: post_ids).pluck(:s3_key)
    Article.where(post_id: post_ids).select(:id, :header_image_key, :blocks)
           .find_each(batch_size: ARTICLE_BATCH_SIZE) { |article| keys.concat(article.image_keys) }
    keys
  end
end
