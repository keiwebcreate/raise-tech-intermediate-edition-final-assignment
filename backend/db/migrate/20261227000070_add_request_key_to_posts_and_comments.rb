# 送り直しても2件にしないための番号（database-design.md 3.6・3.12）。
# 番号を送らない投稿・コメントは NULL（NULL は、一意の索引があっても何行でも入る）
class AddRequestKeyToPostsAndComments < ActiveRecord::Migration[8.1]
  def change
    add_column :posts, :request_key, :string, limit: 32
    add_index :posts, [ :user_id, :request_key ], unique: true
    add_column :comments, :request_key, :string, limit: 32
    add_index :comments, [ :user_id, :post_id, :request_key ], unique: true
  end
end
