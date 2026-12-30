# 投稿のリポスト（database-design.md 3.15）。索引は 4章のとおり
class CreateReposts < ActiveRecord::Migration[8.1]
  def change
    create_table :reposts do |t|
      # 索引は、下の索引の先頭の列が兼ねるので作らない
      t.references :post, null: false, index: false, foreign_key: { on_delete: :cascade }
      t.references :user, null: false, index: false, foreign_key: { on_delete: :cascade }
      t.datetime :created_at, null: false # 行を直すことはないので updated_at は持たない

      t.index [ :post_id, :user_id ], unique: true
      t.index [ :post_id, :id ]
      t.index [ :created_at, :id ]
      t.index [ :user_id, :created_at, :id ]
    end
  end
end
