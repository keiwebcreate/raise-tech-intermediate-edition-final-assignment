# 投稿を作る・直すで共通の、送られた値の確かめ（post.md 7.2）。
# 値は params.permit を通さずに受ける（permit は違う型を黙って落とし、「送られていない」と区別できなくなる）
module PostInput
  # null は「本を付けない」。整数だけを受ける（"12abc" を 12 と読まない）。ない本は 404
  def self.find_book(value)
    return nil if value.nil?

    (value.is_a?(Integer) && Book.find_by(id: value)) or raise ApiError.book_not_found
  end

  # null は「グループの外」。整数で、参加中のグループだけを受ける。
  # ほかは、ないグループも含めて 409（黙って全体に公開しない）
  def self.find_group(value, user)
    return nil if value.nil?

    group = Group.find_by(id: value) if value.is_a?(Integer)
    group&.member?(user) ? group : raise(ApiError.not_group_member)
  end

  # ★保存のトランザクションの、いちばん先に呼ぶ。グループの行を共有ロックして、もう一度確かめる。
  # 退会は同じ行を排他ロックするので、確かめたあと保存が終わるまで抜けられない。
  # クエリキャッシュは使わない（find_group のときの「参加中」が残っていると、そのあとの退会を見落とす）。
  # 読んだグループは post.group に入れ直す。ハッシュタグの記録が、ロックの前に読んだ古い参加方法を見ないように
  def self.recheck_group!(post)
    return unless post.group_id

    Post.uncached do
      group = Group.lock("FOR SHARE").find_by(id: post.group_id)
      raise ApiError.not_group_member unless group&.member?(post.user)

      post.group = group
    end
  end

  # 文字でない値は nil にする（モデルが「本文を入力してください」にする。数は AR が文字に変えてしまう）
  def self.content(value)
    value if value.is_a?(String)
  end

  # 送り直しの番号が同じ、本人の投稿。番号がなければ探さない（番号なしの投稿が当たってしまうため）
  def self.find_sent(user, request_key)
    request_key && Post.find_by(user_id: user.id, request_key: request_key)
  end

  # 送り直しの番号（requestKey）。nil は「送っていない」。小文字の16進32文字でなければ 400。コメントでも使う
  def self.request_key(value)
    return nil if value.nil?
    return value if value.is_a?(String) && value.match?(/\A[0-9a-f]{32}\z/)

    raise ApiError.bad_request
  end
end
