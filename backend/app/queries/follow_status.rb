# 見ている人と、並んでいる人たちの間のフォロー。人数によらず SQL は2回（N+1 を起こさない）
class FollowStatus
  def self.for(viewer:, user_ids:)
    new(following_ids: Follow.where(follower_id: viewer.id, following_id: user_ids).pluck(:following_id).to_set,
        follower_ids: Follow.where(following_id: viewer.id, follower_id: user_ids).pluck(:follower_id).to_set)
  end

  def initialize(following_ids:, follower_ids:)
    @following_ids = following_ids
    @follower_ids = follower_ids
  end

  # 見ている人が、この人をフォローしているか
  def following?(user_id)
    @following_ids.include?(user_id)
  end

  # この人が、見ている人をフォローしているか
  def followed_by?(user_id)
    @follower_ids.include?(user_id)
  end
end
