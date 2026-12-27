# コメントと返信（database-design.md 3.12）。索引は 4章のとおり
class CreateComments < ActiveRecord::Migration[8.1]
  def change
    create_table :comments do |t|
      # 索引は、下の索引の先頭の列が兼ねるので作らない
      t.references :post, null: false, index: false, foreign_key: { on_delete: :cascade }
      t.references :user, null: false, index: true, foreign_key: { on_delete: :cascade }
      # 返信先。直接の返信の数を数えるのにも使う
      t.references :parent_comment, null: true, index: true,
                                    foreign_key: { to_table: :comments, on_delete: :cascade }
      # 返信が並ぶ一番上のコメント
      t.references :root_comment, null: true, index: false,
                                  foreign_key: { to_table: :comments, on_delete: :cascade }
      t.string :content, limit: 280, null: false
      t.datetime :created_at, null: false # 編集しないので updated_at は持たない

      t.index [ :post_id, :parent_comment_id, :created_at, :id ]
      t.index [ :root_comment_id, :created_at, :id ]
      t.check_constraint "(parent_comment_id IS NULL) = (root_comment_id IS NULL)", name: "comments_parent_and_root"
    end
  end
end
