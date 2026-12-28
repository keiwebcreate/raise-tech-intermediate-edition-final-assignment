require "rails_helper"
require "fugit"

RSpec.describe "古い通知を消す仕事（DeleteOldNotificationsJob）" do
  include NotificationHelpers
  before { notification_people }

  it "時計を止めて90日前を残し、1秒古ければ既読・未読とも消す" do
    freeze_time do
      old = notice(created_at: 90.days.ago - 1.second)
      old_read = notice(created_at: 91.days.ago, read_at: 90.days.ago)
      edge = notice(created_at: 90.days.ago)
      current = notice
      DeleteOldNotificationsJob.perform_now
      expect(Notification.ids).to match_array([ edge.id, current.id ])
      expect(Notification.where(id: [ old.id, old_read.id ])).to be_empty
    end
  end

  it "1001件の古い通知を1000件ずつに分けて消す" do
    freeze_time do
      rows = Array.new(1001) { { recipient_id: @recipient.id, notification_type: "followed", created_at: 91.days.ago } }
      Notification.insert_all!(rows)
      edge = notice(created_at: 90.days.ago)
      queries = recorded_sql { DeleteOldNotificationsJob.perform_now }
      expect(Notification.ids).to eq([ edge.id ])
      expect(queries.grep(/\ADELETE FROM `notifications`/).size).to eq(2)
    end
  end

  it "毎日 3:00（日本時間）に流す設定になっている" do
    settings = ActiveSupport::ConfigurationFile.parse(Rails.root.join("config/recurring.yml"))
    task = settings.dig("production", "delete_old_notifications")
    expect(task).to be_present
    expect(task["class"]).to eq("DeleteOldNotificationsJob")
    cron = Fugit.parse(task["schedule"], multi: :fail)
    expect(cron.next_time(Time.utc(2026, 12, 26, 0, 0)).to_t.utc).to eq(Time.utc(2026, 12, 26, 18, 0))
  end
end
