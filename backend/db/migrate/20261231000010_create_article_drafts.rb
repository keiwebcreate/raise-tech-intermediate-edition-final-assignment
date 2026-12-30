# 記事の下書き（article.md、database-design.md 3.11）。公開した記事（posts＋articles）とは別の表で、本人だけが見る
class CreateArticleDrafts < ActiveRecord::Migration[8.1]
  def change
    create_table :article_drafts do |t|
      # 利用者を消すと、下書きも連鎖削除で消える（S3 のファイルはアプリが消す）。索引は下の複合索引が兼ねる
      t.references :user, null: false, index: false, foreign_key: { on_delete: :cascade }
      # グループが消えたら「自分のタイムライン」に戻す（NULL）。MySQL の SET NULL なので CHECK 制約は付けられない
      t.references :group, foreign_key: { on_delete: :nullify }
      t.references :book, foreign_key: { on_delete: :restrict }
      # 下書きは空の題名でもよい
      t.string :title, limit: 100, null: false
      t.string :header_image_key
      # MySQL の json には初期値を付けられないので、アプリが必ず [] 以上を入れる
      t.json :blocks, null: false
      t.timestamps

      t.index [ :user_id, :updated_at ]
    end
  end
end
