# リフレッシュトークン（database-design.md 3.2）。保存するのは SHA-256 のハッシュだけ
class CreateRefreshTokens < ActiveRecord::Migration[8.1]
  def change
    create_table :refresh_tokens do |t|
      t.references :user, null: false, foreign_key: { on_delete: :cascade }
      # 16進数64文字。char は schema.rb に書き残せないので varchar にする
      t.string :token_hash, limit: 64, null: false
      t.datetime :expires_at, null: false
      t.datetime :revoked_at
      # 行を書き換えるのは revoked_at だけなので、updated_at は持たない
      t.datetime :created_at, null: false

      t.index :token_hash, unique: true
      t.index :expires_at
    end
  end
end
