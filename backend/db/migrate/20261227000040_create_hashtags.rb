# ハッシュタグ（database-design.md 3.18・3.19）。索引は 4章のとおり
class CreateHashtags < ActiveRecord::Migration[8.1]
  def change
    create_table :hashtags do |t|
      t.string :name, limit: 30, null: false # そろえた形。# は付けない
      t.datetime :last_used_at, null: false
      t.datetime :created_at, null: false # updated_at は持たない
      t.index :name, unique: true
    end

    create_table :post_hashtags do |t|
      # 索引は、下の索引の先頭の列が兼ねるので作らない
      t.references :post, null: false, index: false, foreign_key: { on_delete: :cascade }
      t.references :hashtag, null: false, index: false, foreign_key: { on_delete: :restrict }
      t.datetime :created_at, null: false
      t.index [ :post_id, :hashtag_id ], unique: true
      t.index [ :hashtag_id, :post_id ]
    end
  end
end
