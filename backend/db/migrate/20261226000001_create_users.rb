# ユーザー（database-design.md 3.1）
# bio・icon_image_key はプロフィールの機能で使う。表は完成形で作っておく
class CreateUsers < ActiveRecord::Migration[8.1]
  def change
    create_table :users do |t|
      t.string :email, limit: 254, null: false
      t.string :password_digest, null: false
      t.string :username, limit: 15, null: false
      t.string :display_name, limit: 50, null: false
      # 表示名をそろえた形（検索に使う。database-design.md 1.2）。NFKC で文字が増えることがあるので長めにとる
      t.string :display_name_normalized, limit: 200, null: false
      t.string :bio, limit: 160
      t.string :icon_image_key
      t.timestamps

      t.index :email, unique: true
      t.index :username, unique: true
      # 照合順序が utf8mb4_0900_bin（大文字と小文字を区別する）なので、大文字が入ると CHECK で断られる
      t.check_constraint "email = LOWER(email)", name: "users_email_lower"
      t.check_constraint "username = LOWER(username)", name: "users_username_lower"
    end
  end
end
