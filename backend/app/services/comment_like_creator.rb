# コメント・返信にいいねする（like.md 4.4・7章）。何回呼んでも、同時に呼んでも1件。
# 1行足すだけなので、投稿の行はロックしない
class CommentLikeCreator
  # 新しく作ったら true、もういいねしていたら false（通知を作るときに使う）
  def self.call(user:, comment_id:)
    comment = Comment.visible_to(user).find_by(id: comment_id) or raise ApiError.comment_not_found
    return false if CommentLike.exists?(comment_id: comment.id, user_id: user.id)

    # belongs_to の確かめ（SELECT）はせず、ID だけで入れる。コメントがないことは外部キーが見つける
    CommentLike.insert!({ comment_id: comment.id, user_id: user.id, created_at: Time.current })
    true
  rescue ActiveRecord::RecordNotUnique
    # 同時に同じいいねが入った
    false
  rescue ActiveRecord::InvalidForeignKey
    # 探したあとにコメントが消えた
    raise ApiError.comment_not_found
  end
end
