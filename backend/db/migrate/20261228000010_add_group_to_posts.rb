# 投稿にグループを足す（database-design.md 3.6・4章）。group_id が NULL の投稿は「グループの外」。
class AddGroupToPosts < ActiveRecord::Migration[8.1]
  def change
    add_column :posts, :group_id, :bigint
    # 外部キーより先に作る（先に外部キーを足すと、MySQL が group_id だけの索引を別に作る）
    add_index :posts, [ :group_id, :created_at, :id ]
    add_foreign_key :posts, :groups, on_delete: :cascade
    # 「すべて」は group_id IS NULL で読むので、上の索引で足りる
    remove_index :posts, [ :created_at, :id ]
  end
end
