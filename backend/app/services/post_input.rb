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

  # 送り直しの番号（requestKey）。nil は「送っていない」。小文字の16進32文字でなければ 400。コメントでも使う
  def self.request_key(value)
    return nil if value.nil?
    return value if value.is_a?(String) && value.match?(/\A[0-9a-f]{32}\z/)

    raise ApiError.bad_request
  end
end
