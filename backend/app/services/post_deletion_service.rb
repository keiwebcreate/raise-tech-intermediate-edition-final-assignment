# 投稿を消す（post.md 4.5・7.2）。本人だけ。
# コメントは、深い返信があると連鎖削除（15段まで）で消せないので、投稿より先に消す。いいねは DB の連鎖削除で消える。
# 通知・S3 のファイル・グループの管理者の削除は、それぞれの機能を作るときに足す
class PostDeletionService
  def self.call(user:, post_id:)
    Post.transaction do
      post = Post.where(user_id: user.id).lock.find_by(id: post_id) or raise ApiError.post_not_found
      CommentTreeDeleter.delete_all_of([ post.id ])
      post.destroy!
    end
  end
end
