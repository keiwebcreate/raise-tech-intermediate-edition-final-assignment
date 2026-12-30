# 公開した記事（article.md、database-design.md 3.10）。題名・本文は記事の行、並び順や見せる相手は posts の行が持つ
class CreateArticles < ActiveRecord::Migration[8.1]
  def change
    create_table :articles do |t|
      # 投稿を消すと、DB の連鎖削除で記事も消える（S3 のファイルはアプリが消す）
      t.references :post, null: false, index: { unique: true }, foreign_key: { on_delete: :cascade }
      t.string :title, limit: 100, null: false
      t.string :header_image_key
      # MySQL の json には初期値を付けられないので、アプリが必ず入れる
      t.json :blocks, null: false
      # 100文字＋「…」
      t.string :excerpt, limit: 101, null: false
      t.integer :char_count, null: false
      t.timestamps
    end
  end
end
