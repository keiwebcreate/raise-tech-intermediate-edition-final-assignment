# コメント・返信を書く（comment.md 4.1・4.5・7章）。確かめる順は 投稿 404 → 返信先 404 → 入力 422（detailed-design.md 2.5）
class CommentCreator
  # attributes は content・parent_comment_id（送られたものだけ）
  def self.call(user:, post_id:, attributes:)
    Comment.transaction do
      # このロックを、トランザクションの最初の SQL にする（database-design.md 7.2）。
      # 同じ投稿の「コメントを消す」「投稿を消す」と順番になり、返信先が途中で消えない。
      # 先にふつうに読むと、その時点の古い写しを読み続け、待っている間に消えた返信先が見えてしまう
      post = Post.visible_to(user).lock.find_by(id: post_id) or raise ApiError.post_not_found
      parent = find_parent(post, attributes[:parent_comment_id])

      Comment.create!(post: post, user: user, parent_comment: parent,
                      root_comment_id: parent && (parent.root_comment_id || parent.id),
                      content: PostInput.content(attributes[:content]))
    end
  end

  # nil は「投稿へのコメント」。整数だけを受け（"12abc" を 12 と読まない）、同じ投稿のコメントに限る
  def self.find_parent(post, value)
    return nil if value.nil?

    (value.is_a?(Integer) && Comment.find_by(id: value, post_id: post.id)) or raise ApiError.parent_comment_not_found
  end
  private_class_method :find_parent
end
