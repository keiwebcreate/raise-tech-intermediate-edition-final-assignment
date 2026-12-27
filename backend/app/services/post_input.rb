# 投稿を作る・直すで共通の、送られた値の確かめ（post.md 7.2）。
# 値は params.permit を通さずに受ける（permit は違う型を黙って落とし、「送られていない」と区別できなくなる）
module PostInput
  # null は「本を付けない」。整数だけを受ける（"12abc" を 12 と読まない）。ない本は 404
  def self.find_book(value)
    return nil if value.nil?

    (value.is_a?(Integer) && Book.find_by(id: value)) or raise ApiError.book_not_found
  end

  # 文字でない値は nil にする（モデルが「本文を入力してください」にする。数は AR が文字に変えてしまう）
  def self.content(value)
    value if value.is_a?(String)
  end

  # 画像・動画はまだ付けられない。黙って捨てずに断る（validate のあとに呼ぶ。validate は errors を消すため）
  def self.check_media(post, value)
    return if value.nil? || value == []

    post.errors.add(:media, "画像・動画が見つかりません。選び直してください")
  end
end
