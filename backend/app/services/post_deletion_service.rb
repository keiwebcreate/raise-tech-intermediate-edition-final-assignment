# 投稿を消す（post.md 4.5・7.2、database-design.md 7.2）。本人と、グループの中の投稿ならそのグループの管理者。
# コメントは、深い返信があると連鎖削除（15段まで）で消せないので、投稿より先に消す。いいねは DB の連鎖削除で消える。
# 終わっていないイベントなら、先に、申し込んでいた人へ中止を知らせる。
# 通知は、中止の知らせ以外を消す（残る中止の通知は、DB が post_id を NULL にする）
class PostDeletionService
  def self.call(user:, post_id:)
    # 通知の索引で、別の投稿の削除と待ち合わないように READ COMMITTED にする（database-design.md 6.1 の9）
    Post.transaction(isolation: :read_committed) do
      # ★id だけで行をロックしてから、消してよい人かを確かめる。ロックの前にふつうの読み取りをすると、
      # ロックを待つ間に足された画像が見えず、ファイルが残る
      post = Post.lock.find_by(id: post_id)
      raise ApiError.post_not_found unless post&.deletable_by?(user)

      notify_removed_event(post, user)
      Notification.delete_for_posts([ post.id ])
      CommentTreeDeleter.delete_all_of([ post.id ])
      # ロックのあとに読む（同時の編集で足された画像も集める）。行は投稿と一緒に消える
      keys = PostMedium.where(post_id: post.id).pluck(:s3_key)
      post.destroy!
      S3ObjectsDeleteJob.schedule(keys) if keys.any? # 確定したあとに予約される
    end
  end

  # 中止しておらず、まだ終わっていないイベントの投稿を消すときは、中止と同じに知らせる（通知 #12）。
  # ロックの順は 投稿 → イベント。ロックを取ったあとに、状態を見る
  def self.notify_removed_event(post, actor)
    return unless post.post_type == "event"

    event = Event.lock.find_by(post_id: post.id)
    NotificationCreator.events_removed(events: [ event ], actor: actor) if event&.active?(Time.current)
  end
  private_class_method :notify_removed_event
end
