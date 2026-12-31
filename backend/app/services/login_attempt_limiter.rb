require "ipaddr"

# ログインの失敗の回数（N-23・detailed-design.md 4.3）。接続元の IP ごと（IPv6 は /64 ごと）に、失敗だけを数える
# 期限は最初の失敗から15分で、失敗を重ねても延びない（本番の Solid Cache も同じ）
class LoginAttemptLimiter
  LIMIT = 10
  PERIOD = 15.minutes
  IPV6_PREFIX = 64

  # 数える単位。IPv6 は1つの回線で /64 の中の住所を自由に変えられるので、/64 ごとにまとめる
  def self.bucket(ip)
    address = IPAddr.new(ip.to_s)
    # IPv4 を IPv6 の形で書いたもの（::ffff:…）は、先に IPv4 へ戻す（戻さないと、この形の全員が同じ /64 になる）
    address = address.native if address.ipv4_mapped?
    address.ipv6? ? "#{address.mask(IPV6_PREFIX)}/#{IPV6_PREFIX}" : address.to_s
  rescue IPAddr::Error
    ip
  end

  def initialize(ip)
    @key = "login_failures:#{self.class.bucket(ip)}"
  end

  # 失敗が10回たまっていたら、次（11回目）からは正しいパスワードでも断る
  def blocked?
    Rails.cache.read(@key).to_i >= LIMIT
  end

  def record_failure
    Rails.cache.increment(@key, 1, expires_in: PERIOD)
  end
end
