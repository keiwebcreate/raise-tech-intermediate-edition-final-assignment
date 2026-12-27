# フォロー（database-design.md 3.3）。索引は 4章のとおり
class CreateFollows < ActiveRecord::Migration[8.1]
  def change
    create_table :follows do |t|
      # 索引は、下の索引の先頭の列が兼ねるので作らない
      t.references :follower, null: false, index: false, foreign_key: { to_table: :users, on_delete: :cascade }
      t.references :following, null: false, index: false, foreign_key: { to_table: :users, on_delete: :cascade }
      t.datetime :created_at, null: false # 行を直すことはないので updated_at は持たない

      t.index [ :follower_id, :following_id ], unique: true
      t.index [ :follower_id, :id ]
      t.index [ :following_id, :id ]
      t.check_constraint "follower_id <> following_id", name: "follows_not_self"
    end
  end
end
