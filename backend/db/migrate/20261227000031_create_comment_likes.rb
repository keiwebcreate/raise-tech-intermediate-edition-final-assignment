# コメントのいいね（database-design.md 3.13）。索引は 4章のとおり
class CreateCommentLikes < ActiveRecord::Migration[8.1]
  def change
    create_table :comment_likes do |t|
      # 索引は、下の索引の先頭の列が兼ねるので作らない
      t.references :comment, null: false, index: false, foreign_key: { on_delete: :cascade }
      # こちらは先頭になる索引がない。外部キーに要るので、はっきり作る
      t.references :user, null: false, index: true, foreign_key: { on_delete: :cascade }
      t.datetime :created_at, null: false # 行を直すことはないので updated_at は持たない

      t.index [ :comment_id, :user_id ], unique: true
      t.index [ :comment_id, :id ]
    end
  end
end
