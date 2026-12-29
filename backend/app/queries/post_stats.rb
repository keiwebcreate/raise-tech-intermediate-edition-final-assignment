# 並んでいる投稿の、数と「見ている人がしたか」をまとめて読む。投稿の数によらず SQL は5回（N+1 を起こさない）
class PostStats
  def self.for(viewer:, post_ids:)
    return new(like_counts: {}, liked_ids: Set.new, comment_counts: {}, repost_counts: {}, reposted_ids: Set.new) if post_ids.empty?

    new(like_counts: PostLike.where(post_id: post_ids).group(:post_id).count,
        liked_ids: PostLike.where(post_id: post_ids, user_id: viewer.id).pluck(:post_id).to_set,
        # 投稿に直接付いたコメントだけ（返信は数えない。comment.md 4.3）
        comment_counts: Comment.where(post_id: post_ids, parent_comment_id: nil).group(:post_id).count,
        repost_counts: Repost.where(post_id: post_ids).group(:post_id).count,
        reposted_ids: Repost.where(post_id: post_ids, user_id: viewer.id).pluck(:post_id).to_set)
  end

  def initialize(like_counts:, liked_ids:, comment_counts:, repost_counts:, reposted_ids:)
    @like_counts = like_counts
    @liked_ids = liked_ids
    @comment_counts = comment_counts
    @repost_counts = repost_counts
    @reposted_ids = reposted_ids
  end

  def like_count(post_id)
    @like_counts.fetch(post_id, 0)
  end

  def comment_count(post_id)
    @comment_counts.fetch(post_id, 0)
  end

  # 見ている人が、この投稿にいいねしたか
  def liked?(post_id)
    @liked_ids.include?(post_id)
  end

  def repost_count(post_id)
    @repost_counts.fetch(post_id, 0)
  end

  # 見ている人が、この投稿をリポストしたか
  def reposted?(post_id)
    @reposted_ids.include?(post_id)
  end
end
