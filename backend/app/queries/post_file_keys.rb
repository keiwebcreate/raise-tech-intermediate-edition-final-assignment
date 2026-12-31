# 投稿と一緒に消える S3 のファイルのキー（database-design.md 7章）。投稿の画像・動画と、記事の画像。
# 行は DB の連鎖削除で消えるので、投稿の行をロックしたあと・消す前に呼ぶ
module PostFileKeys
  # 記事の blocks は大きいので、この件数の投稿ずつ読む（投稿が多くても、1つの SQL の条件が長くならない）
  POST_BATCH_SIZE = 100

  def self.for(post_ids)
    post_ids.each_slice(POST_BATCH_SIZE).flat_map do |ids|
      keys = PostMedium.where(post_id: ids).pluck(:s3_key)
      Article.where(post_id: ids).select(:id, :header_image_key, :blocks)
             .each { |article| keys.concat(article.image_keys) }
      keys
    end
  end
end
