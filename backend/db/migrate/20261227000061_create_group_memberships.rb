# グループのメンバーと承認待ち（database-design.md 3.17）。索引は 4章のとおり
class CreateGroupMemberships < ActiveRecord::Migration[8.1]
  def change
    create_table :group_memberships do |t|
      # 外部キーの索引は、下の索引の先頭の列が兼ねるので作らない
      t.references :group, null: false, index: false, foreign_key: { on_delete: :cascade }
      t.references :user, null: false, index: false, foreign_key: { on_delete: :cascade }
      t.string :status, limit: 10, null: false
      # 承認待ちは NULL
      t.datetime :joined_at
      t.timestamps

      t.index [ :group_id, :user_id ], unique: true
      t.index [ :group_id, :status, :joined_at ]
      t.index [ :user_id, :status, :joined_at ]
      t.check_constraint "status IN ('member', 'pending')", name: "group_memberships_status"
      t.check_constraint "(status = 'member') = (joined_at IS NOT NULL)", name: "group_memberships_joined_at"
    end
  end
end
