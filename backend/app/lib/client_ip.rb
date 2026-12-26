require "ipaddr"

# 接続元の IP アドレス（detailed-design.md 4.4）
# 本番は CloudFront → ALB を通るので、Rails の remote_ip は CloudFront の住所になる。CloudFront が付けるヘッダーを読む
module ClientIp
  HEADER = "HTTP_CLOUDFRONT_VIEWER_ADDRESS".freeze

  def self.from(request, trust_cloudfront: Rails.configuration.x.trust_cloudfront_viewer_address)
    if trust_cloudfront
      ip = parse(request.get_header(HEADER))
      return ip if ip
    end
    request.remote_ip
  end

  # IPv4 は "203.0.113.7:51234"、IPv6 は "2001:db8::1:51234"（角かっこなし。念のため "[…]:port" も読む）
  def self.parse(raw)
    return nil if raw.blank?

    value = raw.strip
    host = value.start_with?("[") ? value[/\A\[([^\]]+)\]/, 1] : value.rpartition(":").first
    return nil if host.blank?

    IPAddr.new(host).to_s
  rescue IPAddr::InvalidAddressError
    nil
  end
end
