# 投稿のいいねを取り消す（like.md 4.1・7章）。いいねしていなくても何もしないで終わる
class PostLikeRemover
  # 見られなくなった投稿のいいねは外せない（like.md 7.1 の 3）
  def self.call(user:, post_id:)
    post = Post.visible_to(user).find_by(id: post_id) or raise ApiError.post_not_found
    PostLike.where(post_id: post.id, user_id: user.id).delete_all
  end
end
