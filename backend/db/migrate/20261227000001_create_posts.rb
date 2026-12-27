# 投稿（database-design.md 3.6）。索引は 4章のとおり
# group_id は、groups の表を作るときに足す。そのとき「すべて」の索引は (group_id, created_at, id) に替える
class CreatePosts < ActiveRecord::Migration[8.1]
  def change
    create_table :posts do |t|
      # user_id・book_id の索引は、下の索引の先頭の列が兼ねるので作らない
      t.references :user, null: false, index: false, foreign_key: { on_delete: :cascade }
      t.references :book, null: true, index: false, foreign_key: { on_delete: :restrict }
      t.string :post_type, limit: 10, null: false
      t.string :content, limit: 280
      t.datetime :edited_at
      t.timestamps

      t.index [ :created_at, :id ]
      t.index [ :user_id, :created_at, :id ]
      t.index [ :book_id, :created_at, :id ]
      t.check_constraint "post_type IN ('normal', 'event', 'article')", name: "posts_post_type"
      t.check_constraint "(post_type = 'article') = (content IS NULL)", name: "posts_content_by_type"
    end
  end
end
