# 「同じ」とみなしたい文字をそろえる（database-design.md 1.2）
# NFKC（全角の英数字 → 半角、半角カナ → 全角カナ）＋小文字。ひらがなとカタカナは別のまま
# 検索の言葉も、保存するときと同じこの関数でそろえてから探す
module TextNormalizer
  def self.call(text)
    text.to_s.unicode_normalize(:nfkc).downcase
  end
end
