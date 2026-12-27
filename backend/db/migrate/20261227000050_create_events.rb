# イベントと申し込み（database-design.md 3.8・3.9）。索引は 4章のとおり
class CreateEvents < ActiveRecord::Migration[8.1]
  def change
    create_table :events do |t|
      t.references :post, null: false, index: { unique: true }, foreign_key: { on_delete: :cascade }
      t.string :title, limit: 50, null: false
      t.datetime :starts_at, null: false
      t.datetime :ends_at, null: false
      t.string :location_type, limit: 10, null: false
      t.string :venue, limit: 100
      t.string :online_url, limit: 500
      t.integer :capacity, limit: 2, null: false
      t.datetime :deadline_at, null: false
      t.datetime :canceled_at
      t.timestamps

      t.index :starts_at
      t.check_constraint "ends_at > starts_at", name: "events_ends_after_start"
      t.check_constraint "deadline_at <= starts_at", name: "events_deadline_before_start"
      t.check_constraint "capacity BETWEEN 2 AND 100", name: "events_capacity"
      t.check_constraint "online_url LIKE 'https://%'", name: "events_online_url_https"
      # 種類が2つのどちらかであることも、これで守る
      t.check_constraint "(location_type = 'venue' AND venue IS NOT NULL AND online_url IS NULL) OR " \
                         "(location_type = 'online' AND online_url IS NOT NULL AND venue IS NULL)",
                         name: "events_location"
    end

    create_table :event_participations do |t|
      # event_id の索引は、下の索引の先頭の列が兼ねる。user_id は (user_id, status) が兼ねる
      t.references :event, null: false, index: false, foreign_key: { on_delete: :cascade }
      t.references :user, null: false, index: false, foreign_key: { on_delete: :cascade }
      t.string :status, limit: 20, null: false
      t.timestamps

      t.index [ :event_id, :user_id ], unique: true
      t.index [ :event_id, :status, :created_at, :id ]
      t.index [ :user_id, :status ]
      t.check_constraint "status IN ('participating', 'waiting')", name: "event_participations_status"
    end
  end
end
