# ログイン（authentication.md 4.2）。できればユーザーを返し、できなければ ApiError（401・429）
class Login
  def self.call(email:, password:, ip:)
    limiter = LoginAttemptLimiter.new(ip)
    raise ApiError.too_many_login_attempts if limiter.blocked?

    user = authenticate(email, password)
    unless user
      limiter.record_failure
      raise ApiError.invalid_credentials
    end
    user
  end

  def self.authenticate(email, password)
    # bcrypt は NUL 文字があると例外を出す。そのようなパスワードは登録できないので、違うものとする
    return nil if password.include?("\0")

    # authenticate_by は、いないメールアドレスでも照らし合わせを1回する（時間で登録の有無が分からないように）
    User.authenticate_by(email: email, password: password)
  end
  private_class_method :authenticate
end
