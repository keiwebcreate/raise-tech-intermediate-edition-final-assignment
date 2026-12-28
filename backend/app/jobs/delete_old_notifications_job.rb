# 90日より古い通知を消す（NT-05。detailed-design.md 6章。時刻は config/recurring.yml）
class DeleteOldNotificationsJob < ApplicationJob
  def perform
    # 一度に全部消さず、1,000件ずつ消す（DB を長くロックしないため）
    Notification.expired(Time.current).in_batches(of: 1000).delete_all
  end
end
