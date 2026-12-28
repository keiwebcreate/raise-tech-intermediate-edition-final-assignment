# アプリ内の通知（database-design.md 3.20）。索引は 4章のとおり
class CreateNotifications < ActiveRecord::Migration[8.1]
  TYPES = %w[
    post_liked comment_liked post_commented comment_replied followed post_reposted
    event_applied event_waitlisted event_participation_canceled event_promoted
    event_time_changed event_place_changed event_canceled event_application_revoked
    group_join_requested group_join_approved group_deleted
  ].freeze

  def change
    create_table :notifications do |t|
      # 知らせる相手。索引は、下の索引の先頭の列が兼ねるので作らない
      t.references :recipient, null: false, index: false, foreign_key: { to_table: :users, on_delete: :cascade }
      # した人。人のしたことでない知らせは NULL
      t.references :actor, null: true, index: true, foreign_key: { to_table: :users, on_delete: :cascade }
      t.string :notification_type, limit: 40, null: false
      # 投稿が消えても、中止の通知は残すので NULL にする
      t.references :post, null: true, index: true, foreign_key: { on_delete: :nullify }
      t.references :comment, null: true, index: true, foreign_key: { on_delete: :cascade }
      t.references :group, null: true, index: true, foreign_key: { on_delete: :cascade }
      t.string :subject_text, limit: 50
      t.string :excerpt, limit: 31
      t.string :dedupe_key, limit: 100
      t.datetime :read_at
      t.datetime :created_at, null: false # 直さないので updated_at は持たない

      t.index [ :recipient_id, :id ]
      t.index [ :recipient_id, :read_at ]
      t.index :dedupe_key, unique: true
      t.index :created_at
      t.check_constraint "notification_type IN (#{TYPES.map { |type| "'#{type}'" }.join(', ')})",
                         name: "notifications_type"
    end
  end
end
