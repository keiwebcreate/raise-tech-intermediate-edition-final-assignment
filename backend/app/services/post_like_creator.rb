# 投稿にいいねする（like.md 4.1・7章）。何回呼んでも、同時に呼んでも1件
class PostLikeCreator
  # 新しく作ったら true、もういいねしていたら false（通知を作るときに使う）
  def self.call(user:, post_id:)
    post = Post.visible_to(user).find_by(id: post_id) or raise ApiError.post_not_found
    return false if PostLike.exists?(post_id: post.id, user_id: user.id)

    # belongs_to の確かめ（SELECT）はせず、ID だけで入れる。投稿がないことは外部キーが見つける
    PostLike.insert!({ post_id: post.id, user_id: user.id, created_at: Time.current })
    true
  rescue ActiveRecord::RecordNotUnique
    # 同時に同じいいねが入った
    false
  rescue ActiveRecord::InvalidForeignKey
    # 探したあとに投稿が消えた
    raise ApiError.post_not_found
  end
end
