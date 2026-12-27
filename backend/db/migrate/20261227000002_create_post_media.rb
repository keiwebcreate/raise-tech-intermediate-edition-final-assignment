# 投稿の画像・動画（database-design.md 3.7）
class CreatePostMedia < ActiveRecord::Migration[8.1]
  def change
    create_table :post_media do |t|
      # post_id の索引は、下の (post_id, position) の先頭の列が兼ねるので作らない
      t.references :post, null: false, index: false, foreign_key: { on_delete: :cascade }
      t.string :media_type, limit: 10, null: false
      t.string :s3_key, null: false
      t.integer :position, limit: 1, null: false
      t.datetime :created_at, null: false

      t.index [ :post_id, :position ], unique: true
      t.index :s3_key, unique: true
      t.check_constraint "media_type IN ('image', 'video')", name: "post_media_media_type"
      t.check_constraint "position BETWEEN 1 AND 4", name: "post_media_position"
    end
  end
end
