# ログインの失敗の回数（N-23・detailed-design.md 4.3）。接続元の IP ごとに、失敗だけを数える
# 期限は最初の失敗から15分で、失敗を重ねても延びない（本番の Solid Cache も同じ）
class LoginAttemptLimiter
  LIMIT = 10
  PERIOD = 15.minutes

  def initialize(ip)
    @key = "login_failures:#{ip}"
  end

  # 失敗が10回たまっていたら、次（11回目）からは正しいパスワードでも断る
  def blocked?
    Rails.cache.read(@key).to_i >= LIMIT
  end

  def record_failure
    Rails.cache.increment(@key, 1, expires_in: PERIOD)
  end
end
