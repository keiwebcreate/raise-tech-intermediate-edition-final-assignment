# グループ（database-design.md 3.16）。索引は 4章のとおり。
# groups は MySQL の予約語なので、SQL を手で書くところは `groups` と囲む（Rails は自動で囲む）
class CreateGroups < ActiveRecord::Migration[8.1]
  def change
    create_table :groups do |t|
      # 管理者（グループを作った人。1人だけ）
      t.references :owner, null: false, index: true, foreign_key: { to_table: :users, on_delete: :cascade }
      t.string :name, limit: 50, null: false
      t.string :name_normalized, limit: 200, null: false
      t.string :description, limit: 500
      t.string :join_policy, limit: 10, null: false, default: "open"
      t.timestamps

      t.index :created_at # 同じ日時の中は、主キー（id）の順で読める
      t.check_constraint "join_policy IN ('open', 'approval')", name: "groups_join_policy"
    end
  end
end
