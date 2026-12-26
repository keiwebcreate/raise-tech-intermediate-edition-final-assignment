# 本（database-design.md 3.4）。NDL サーチから取り込んだ本と、手で入れた本を全員で共有する
class CreateBooks < ActiveRecord::Migration[8.1]
  def change
    create_table :books do |t|
      t.string :source, limit: 10, null: false
      t.string :ndl_id, limit: 255
      # 13けたの ISBN。char は schema.rb に書き残せないので varchar にする（token_hash と同じ）
      t.string :isbn13, limit: 13
      t.string :title, limit: 500, null: false
      t.string :authors, limit: 500
      t.string :publisher, limit: 255
      t.integer :published_year, limit: 2
      t.timestamps

      t.index :ndl_id, unique: true
      t.index :isbn13, unique: true
      t.check_constraint "source IN ('ndl', 'manual')", name: "books_source"
      # NDL の本だけが NDL の ID を持つ
      t.check_constraint "(source = 'ndl') = (ndl_id IS NOT NULL)", name: "books_ndl_id"
    end
  end
end
