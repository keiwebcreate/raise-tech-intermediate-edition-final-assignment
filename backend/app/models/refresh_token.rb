# リフレッシュトークン（authentication.md 7.1・database-design.md 3.2）
# トークンそのもの（raw）は Cookie に入れて渡すだけで、DB には SHA-256 のハッシュだけを持つ
class RefreshToken < ApplicationRecord
  LIFETIME = 7.days

  belongs_to :user

  # 新しく発行して、トークンそのものを返す
  def self.issue_for(user)
    raw = SecureRandom.urlsafe_base64(32)
    create!(user: user, token_hash: digest(raw), expires_at: LIFETIME.from_now)
    raw
  end

  # 使ったトークンを取り消して、新しいものを発行する。[ユーザー, 新しいトークン] か、使えなければ nil
  #
  # ★ここで例外を投げないこと。使い回しを見つけたときの「全部の取り消し」まで巻き戻ってしまう。
  #   nil を返して、呼んだ側が 401 にする
  def self.rotate(raw)
    transaction do
      # 行をロックする。同じトークンが同時に来ても、2つめは1つめが終わってから読む
      token = lock.find_by(token_hash: digest(raw))
      next nil if token.nil?

      # 取り消し済みのトークンが来た＝盗まれたとみなし、その人の有効なトークンをすべて取り消す
      if token.revoked_at
        where(user_id: token.user_id, revoked_at: nil).update_all(revoked_at: Time.current)
        next nil
      end
      next nil if token.expires_at <= Time.current

      token.update!(revoked_at: Time.current)
      [ token.user, issue_for(token.user) ]
    end
  end

  # ログアウト用。取り消し済みでも、使い回しとはみなさない
  def self.revoke(raw)
    where(token_hash: digest(raw), revoked_at: nil).update_all(revoked_at: Time.current)
  end

  def self.digest(raw)
    Digest::SHA256.hexdigest(raw.to_s)
  end
  private_class_method :digest
end
