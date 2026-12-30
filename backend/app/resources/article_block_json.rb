# 記事のブロックを返事の形にする。画像のブロックにだけ、期限付きの imageUrl を付ける（DB には入れない）
module ArticleBlockJson
  def self.with_urls(blocks)
    blocks.map do |block|
      block["type"] == "image" ? block.merge("imageUrl" => MediaStorage.url(block["imageKey"])) : block
    end
  end
end
