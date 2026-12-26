# 本棚の記録（database-design.md 3.5）。索引は 4章のとおり
class CreateBookshelfEntries < ActiveRecord::Migration[8.1]
  def change
    create_table :bookshelf_entries do |t|
      # user_id・book_id の索引は、下の索引の先頭の列が兼ねるので作らない
      t.references :user, null: false, index: false, foreign_key: { on_delete: :cascade }
      t.references :book, null: false, index: false, foreign_key: { on_delete: :restrict }
      t.string :status, limit: 20, null: false
      t.integer :rating, limit: 1
      t.string :review, limit: 1000
      t.boolean :is_public, null: false, default: true
      t.string :cover_image_key, limit: 255
      t.datetime :finished_at
      t.timestamps

      t.index [ :user_id, :book_id ], unique: true
      t.index [ :user_id, :status, :finished_at ]
      t.index [ :book_id, :is_public, :status ]
      t.index [ :book_id, :is_public, :updated_at ]
      t.index :cover_image_key, unique: true
      t.check_constraint "status IN ('want_to_read', 'reading', 'read')", name: "bookshelf_entries_status"
      t.check_constraint "rating BETWEEN 1 AND 5", name: "bookshelf_entries_rating_range"
      t.check_constraint "rating IS NULL OR status = 'read'", name: "bookshelf_entries_rating_only_read"
      t.check_constraint "finished_at IS NULL OR status = 'read'", name: "bookshelf_entries_finished_at_only_read"
    end
  end
end
