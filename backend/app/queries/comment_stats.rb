# 並んでいるコメントの、数と「見ている人がしたか」をまとめて読む。コメントの数によらず SQL は4回（N+1 を起こさない）
class CommentStats
  def self.for(viewer:, comment_ids:)
    return new(like_counts: {}, liked_ids: Set.new, reply_counts: {}, thread_reply_counts: {}) if comment_ids.empty?

    new(like_counts: CommentLike.where(comment_id: comment_ids).group(:comment_id).count,
        liked_ids: CommentLike.where(comment_id: comment_ids, user_id: viewer.id).pluck(:comment_id).to_set,
        # 直接の返信
        reply_counts: Comment.where(parent_comment_id: comment_ids).group(:parent_comment_id).count,
        # 一番上のコメントの下に並ぶ返信すべて（返信の返信も含む）
        thread_reply_counts: Comment.where(root_comment_id: comment_ids).group(:root_comment_id).count)
  end

  def initialize(like_counts:, liked_ids:, reply_counts:, thread_reply_counts:)
    @like_counts = like_counts
    @liked_ids = liked_ids
    @reply_counts = reply_counts
    @thread_reply_counts = thread_reply_counts
  end

  def like_count(comment_id)
    @like_counts.fetch(comment_id, 0)
  end

  # 見ている人が、このコメントにいいねしたか
  def liked?(comment_id)
    @liked_ids.include?(comment_id)
  end

  def reply_count(comment_id)
    @reply_counts.fetch(comment_id, 0)
  end

  def thread_reply_count(comment_id)
    @thread_reply_counts.fetch(comment_id, 0)
  end
end
