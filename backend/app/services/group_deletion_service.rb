# グループを消す（GR-09。group.md 4.9、database-design.md 7.2）。管理者だけ。
# 中の投稿（抜けた人のものも）・コメント・画像・イベント・申し込み・メンバー・承認待ちが消える。
# 本・本棚の記録・hashtags の行は残る
class GroupDeletionService
  def self.call(owner:, group_id:)
    # 新しい投稿・参加・申し込みは、ここで待つ
    GroupLock.call(group_id: group_id, owner: owner) do |group|
      post_ids = lock_posts(group)
      NotificationCreator.events_removed(events: lock_active_events(post_ids), actor: owner)
      NotificationCreator.group_deleted(group: group)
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

  # 中の、中止しておらず終わっていないイベントを、id の小さい順にまとめてロックする（投稿はもうロックしてある）。
  # ロックを待っている間に、中止・終了になったイベントは入れない
  def self.lock_active_events(post_ids)
    ids = Event.where(post_id: post_ids).active(Time.current).pluck(:id)
    Event.where(id: ids).order(:id).lock.to_a.select { |event| event.active?(Time.current) }
  end
  private_class_method :lock_posts, :lock_active_events
end
