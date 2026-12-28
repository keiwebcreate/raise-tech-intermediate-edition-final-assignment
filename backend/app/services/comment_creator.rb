# コメント・返信を書く（comment.md 4.1・4.5・7章）。
# 確かめる順は 番号の形 400 → 投稿 404 → 同じ番号のコメント → 返信先 404 → 入力 422（detailed-design.md 2.5）
class CommentCreator
  # attributes は content・parent_comment_id・request_key（送られたものだけ）
  def self.call(user:, post_id:, attributes:)
    request_key = PostInput.request_key(attributes[:request_key])

    Comment.transaction do
      # このロックを、トランザクションの最初の SQL にする（database-design.md 7.2）。
      # 同じ投稿の「コメントを消す」「投稿を消す」と順番になり、返信先が途中で消えない。
      # 先にふつうに読むと、その時点の古い写しを読み続け、待っている間に消えた返信先が見えてしまう
      post = Post.visible_to(user).lock.find_by(id: post_id) or raise ApiError.post_not_found
      # 送り直しなら、前のコメントを返す。投稿の行をロックしたあとに読むので、同時に2つ来ても順番になる
      find_sent(user, post, request_key) || create(user, post, attributes, request_key)
    end
  end

  # 番号がなければ探さない（番号なしのコメントが当たってしまうため）
  def self.find_sent(user, post, request_key)
    request_key && Comment.find_by(user_id: user.id, post_id: post.id, request_key: request_key)
  end

  def self.create(user, post, attributes, request_key)
    parent = find_parent(post, attributes[:parent_comment_id])

    comment = Comment.create!(post: post, user: user, parent_comment: parent,
                              root_comment_id: parent && (parent.root_comment_id || parent.id),
                              content: PostInput.content(attributes[:content]), request_key: request_key)
    # 送り直し（find_sent）では、ここを通らないので通知は増えない
    NotificationCreator.commented(comment: comment)
    comment
  end

  # nil は「投稿へのコメント」。整数だけを受け（"12abc" を 12 と読まない）、同じ投稿のコメントに限る
  def self.find_parent(post, value)
    return nil if value.nil?

    (value.is_a?(Integer) && Comment.find_by(id: value, post_id: post.id)) or raise ApiError.parent_comment_not_found
  end
  private_class_method :find_sent, :create, :find_parent
end
