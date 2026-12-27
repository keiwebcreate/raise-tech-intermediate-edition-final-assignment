# フォローをやめる（profile.md 7章）。フォローしていなくても何もしないで終わる
class FollowRemover
  def self.call(user:, target:)
    Follow.where(follower_id: user.id, following_id: target.id).delete_all
  end
end
