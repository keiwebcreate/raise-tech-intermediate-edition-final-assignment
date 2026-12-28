# グループを消す（GR-09。group.md 4.9、database-design.md 7.2）。管理者だけ。
# 中の投稿（抜けた人のものも）・コメント・画像・イベント・申し込み・メンバー・承認待ちが消える。
# 本・本棚の記録・hashtags の行は残る
class GroupDeletionService
  def self.call(owner:, group_id:)
    # 新しい投稿・参加・申し込みは、ここで待つ
    GroupLock.call(group_id: group_id, owner: owner) do |group|
      post_ids = lock_posts(group)
      # 通知 #12（中のイベントの中止）・#16（グループの削除）は、ここに足す。
      # そのときは、終わっていないイベントを id の小さい順にまとめてロックする
      Notification.delete_for_posts(post_ids) # グループを指す通知は、DB の連鎖削除で消える
      # 深い返信があると連鎖削除（15段まで）で消せないので、コメントは先に消す
      CommentTreeDeleter.delete_all_of(post_ids)
      # ★投稿のロックのあとに読む（直前の編集で足された画像も集める）
      keys = PostMedium.where(post_id: post_ids).pluck(:s3_key)
      group.destroy! # ほかは DB の連鎖削除で消える
      S3ObjectsDeleteJob.schedule(keys) # 確定したあとに予約される
    end
  end

  # 中の投稿の行を、id の小さい順にまとめてロックする（コメント・編集・投稿の削除が、ここで待つ）。
  # ロックできた投稿の id を返す（待っている間に消された投稿は入らない）
  def self.lock_posts(group)
    ids = Post.where(group_id: group.id).pluck(:id)
    Post.where(id: ids).order(:id).lock.pluck(:id)
  end
  private_class_method :lock_posts
end
