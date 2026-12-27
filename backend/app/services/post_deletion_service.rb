# 投稿を消す（post.md 4.5・7.2）。本人だけ。
# いいねは DB の連鎖削除で消える。
# コメント・通知・S3 のファイル・グループの管理者の削除は、それぞれの機能を作るときに足す
class PostDeletionService
  def self.call(user:, post_id:)
    Post.transaction do
      post = Post.where(user_id: user.id).lock.find_by(id: post_id) or raise ApiError.post_not_found
      post.destroy!
    end
  end
end
