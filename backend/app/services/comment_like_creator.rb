# コメント・返信にいいねする（like.md 4.4・7章）。何回呼んでも、同時に呼んでも1件
class CommentLikeCreator
  # 新しく作ったら true、もういいねしていたら false
  def self.call(user:, comment_id:)
    comment = Comment.visible_to(user).find_by(id: comment_id) or raise ApiError.comment_not_found
    return false if CommentLike.exists?(comment_id: comment.id, user_id: user.id)

    CommentLike.transaction do
      lock_post(comment)
      # belongs_to の確かめ（SELECT）はせず、ID だけで入れる。コメントがないことは外部キーが見つける
      CommentLike.insert!({ comment_id: comment.id, user_id: user.id, created_at: Time.current })
      NotificationCreator.comment_liked(comment: comment, actor: user)
    end
    true
  rescue ActiveRecord::RecordNotUnique
    # 同時に同じいいねが入った
    false
  rescue ActiveRecord::InvalidForeignKey
    # 探したあとにコメントが消えた
    raise ApiError.comment_not_found
  end

  # 通知の行は投稿も指すので、いいねを足すと投稿の行にも共有ロックがかかる。コメントの削除は
  # 投稿 → コメントの順にロックするので、こちらも先に投稿をロックして、待ち合わないようにする
  # （database-design.md 6.1・7.2）。中身は使わないので、ここは visible_to を通さない
  def self.lock_post(comment)
    Post.where(id: comment.post_id).lock("FOR SHARE").pick(:id) or raise ApiError.comment_not_found
  end
  private_class_method :lock_post
end
