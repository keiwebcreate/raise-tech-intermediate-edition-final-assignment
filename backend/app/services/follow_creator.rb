# フォローする（profile.md 7章）。何回呼んでも、同時に呼んでも1件
class FollowCreator
  # 新しく作ったら true、もうフォローしていたら false
  def self.call(user:, target:)
    raise ApiError.cannot_follow_self if user.id == target.id
    return false if Follow.exists?(follower_id: user.id, following_id: target.id)

    Follow.transaction do
      # belongs_to の確かめ（SELECT）はせず、ID だけで入れる。相手がいないことは外部キーが見つける
      Follow.insert!({ follower_id: user.id, following_id: target.id, created_at: Time.current })
      NotificationCreator.followed(user: target, actor: user)
    end
    true
  rescue ActiveRecord::RecordNotUnique
    # 同時に同じフォローが入った
    false
  rescue ActiveRecord::InvalidForeignKey
    # 探したあとに相手が退会した
    raise ApiError.user_not_found
  end
end
