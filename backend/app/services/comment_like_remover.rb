# コメントのいいねを取り消す（like.md 4.4・7章）。いいねしていなくても何もしないで終わる
class CommentLikeRemover
  # 見られなくなった投稿のコメントのいいねは外せない（like.md 7.1 の 3）
  def self.call(user:, comment_id:)
    comment = Comment.visible_to(user).find_by(id: comment_id) or raise ApiError.comment_not_found
    CommentLike.where(comment_id: comment.id, user_id: user.id).delete_all
  end
end
