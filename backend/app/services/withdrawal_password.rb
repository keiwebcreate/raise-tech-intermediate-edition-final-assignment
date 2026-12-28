# 退会のパスワードの確かめ（authentication.md 4.5）。違えば ApiError（422・429）。
# 失敗はログインの失敗と一緒に数える（N-23）。bcrypt は時間がかかるので、トランザクションの外で呼ぶ
class WithdrawalPassword
  MESSAGE = "パスワードが正しくありません"

  # password は送られた値のまま（文字列にそろえない。数の 12345678 を正しいパスワードにしない）
  def self.verify!(user:, password:, ip:)
    limiter = LoginAttemptLimiter.new(ip)
    raise ApiError.too_many_login_attempts if limiter.blocked?
    return if match?(user, password)

    limiter.record_failure
    raise ApiError.validation(field: "password", message: MESSAGE)
  end

  def self.match?(user, password)
    # bcrypt は NUL 文字があると例外を出す。そのようなパスワードは登録できないので、違うものとする
    password.is_a?(String) && !password.include?("\0") && user.authenticate(password).present?
  end
  private_class_method :match?
end
