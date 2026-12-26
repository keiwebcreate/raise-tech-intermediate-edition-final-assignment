# アクセストークン（JWT。authentication.md 7.1）。中身はユーザーの id だけで、DB には記録しない
module AccessToken
  ALGORITHM = "HS256".freeze
  LIFETIME = 15.minutes

  def self.issue(user)
    now = Time.now.to_i
    payload = { sub: user.id.to_s, iat: now, exp: now + LIFETIME.to_i }
    JWT.encode(payload, secret, ALGORITHM)
  end

  # 読めたらユーザーの id、だめ（署名違い・期限切れ・形がおかしい）なら nil
  def self.user_id_from(token)
    # アルゴリズムは必ず指定する（指定しないと、署名なし〈alg: none〉などを受け入れる恐れがある）
    payload, = JWT.decode(token.to_s, secret, true, algorithms: [ ALGORITHM ], required_claims: %w[exp sub])
    Integer(payload["sub"].to_s, 10, exception: false)
  rescue JWT::DecodeError
    nil
  end

  def self.secret
    Rails.configuration.x.jwt_secret
  end
  private_class_method :secret
end
