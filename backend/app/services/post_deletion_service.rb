# 投稿を消す（post.md 4.5・7.2、database-design.md 7.2）。本人だけ。
# いいねは DB の連鎖削除で消える。
# コメント・通知・グループの管理者の削除は、それぞれの機能を作るときに足す
class PostDeletionService
  def self.call(user:, post_id:)
    Post.transaction do
      post = Post.where(user_id: user.id).lock.find_by(id: post_id) or raise ApiError.post_not_found
      # ロックのあとに読む（同時の編集で足された画像も集める）。行は投稿と一緒に消える
      keys = PostMedium.where(post_id: post.id).pluck(:s3_key)
      post.destroy!
      S3ObjectsDeleteJob.schedule(keys) if keys.any? # 確定したあとに予約される
    end
  end
end
