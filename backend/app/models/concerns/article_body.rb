# 題名・見出し画像・ブロックを持つもの（公開した記事と、下書き）で共通のこと
module ArticleBody
  extend ActiveSupport::Concern

  # この記事が使っている画像のキー（見出し画像と文中）
  def image_keys
    [ header_image_key, *ArticleBlocks.image_keys(blocks || []) ].compact
  end
end
