# アプリ内の通知（notification.md、database-design.md 3.20）。何を誰に知らせるかは NotificationCreator
class Notification < ApplicationRecord
  TYPES = %w[
    post_liked comment_liked post_commented comment_replied followed post_reposted
    event_applied event_waitlisted event_participation_canceled event_promoted
    event_time_changed event_place_changed event_canceled event_application_revoked
    group_join_requested group_join_approved group_deleted
  ].freeze
  # これより古いものは出さずに、消す（NT-05）
  RETENTION = 90.days
  # コメント・返信の書き出しの長さ
  EXCERPT_LENGTH = 30

  belongs_to :recipient, class_name: "User"
  belongs_to :actor, class_name: "User", optional: true

  enum :notification_type, TYPES.index_with(&:itself), scopes: false, instance_methods: false, validate: true

  # 自分あてのもの。利用者に返す・変える所は、必ずここから始める
  def self.addressed_to(user)
    where(recipient_id: user.id)
  end

  # 90日前ちょうどまで（それより1秒でも古いものは入らない）
  def self.recent(now)
    where(created_at: (now - RETENTION)..)
  end

  # recent の残り（消すもの）
  def self.expired(now)
    where(created_at: ...(now - RETENTION))
  end

  # 投稿を消すとき、押しても行き先のなくなる通知を消す（database-design.md 7.2）。
  # 中止の通知は残す（post_id は DB が NULL にする）
  def self.delete_for_posts(post_ids)
    where(post_id: post_ids).where.not(notification_type: "event_canceled").delete_all
  end
end
