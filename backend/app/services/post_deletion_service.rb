# 投稿を消す（post.md 4.5・7.2、database-design.md 7.2）。本人と、グループの中の投稿ならそのグループの管理者。
# コメントは、深い返信があると連鎖削除（15段まで）で消せないので、投稿より先に消す。いいねは DB の連鎖削除で消える。
# 通知は、通知の機能を作るときに足す
class PostDeletionService
  def self.call(user:, post_id:)
    Post.transaction do
      # ★id だけで行をロックしてから、消してよい人かを確かめる。ロックの前にふつうの読み取りをすると、
      # ロックを待つ間に足された画像が見えず、ファイルが残る
      post = Post.lock.find_by(id: post_id)
      raise ApiError.post_not_found unless post&.deletable_by?(user)

      CommentTreeDeleter.delete_all_of([ post.id ])
      # ロックのあとに読む（同時の編集で足された画像も集める）。行は投稿と一緒に消える
      keys = PostMedium.where(post_id: post.id).pluck(:s3_key)
      post.destroy!
      S3ObjectsDeleteJob.schedule(keys) if keys.any? # 確定したあとに予約される
    end
  end
end
