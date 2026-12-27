# 並んでいる投稿の、数と「見ている人がしたか」をまとめて読む。投稿の数によらず SQL は2回（N+1 を起こさない）。
# コメント数・リポスト数も、それぞれの機能を作るときにここへ足す
class PostStats
  def self.for(viewer:, post_ids:)
    return new(like_counts: {}, liked_ids: Set.new) if post_ids.empty?

    new(like_counts: PostLike.where(post_id: post_ids).group(:post_id).count,
        liked_ids: PostLike.where(post_id: post_ids, user_id: viewer.id).pluck(:post_id).to_set)
  end

  def initialize(like_counts:, liked_ids:)
    @like_counts = like_counts
    @liked_ids = liked_ids
  end

  def like_count(post_id)
    @like_counts.fetch(post_id, 0)
  end

  # 見ている人が、この投稿にいいねしたか
  def liked?(post_id)
    @liked_ids.include?(post_id)
  end
end
