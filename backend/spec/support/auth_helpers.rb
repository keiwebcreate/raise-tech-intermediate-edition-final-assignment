# 認証の request spec で使う補助
module AuthHelpers
  # テストの cookies は Path が違うと読めないことがあるので、Set-Cookie ヘッダーから読む
  def set_cookie_line(name)
    Array(response.headers["set-cookie"]).flat_map { |value| value.split("\n") }
                                          .reverse.find { |line| line.start_with?("#{name}=") }
  end

  def set_cookie_value(name)
    value = set_cookie_line(name)&.split(";")&.first&.split("=", 2)&.at(1)
    value && Rack::Utils.unescape(value)
  end

  # 属性を小文字の並びにする（"path=/api"・"httponly" など）
  def set_cookie_attributes(name)
    set_cookie_line(name).to_s.split(";").drop(1).map { |part| part.strip.downcase }
  end

  # 消す指示（値が空で max-age=0）が付いているか
  def cookie_cleared?(name)
    set_cookie_value(name).to_s.empty? && set_cookie_attributes(name).include?("max-age=0")
  end

  # ログイン済みにする（アクセストークンの Cookie を入れる）
  def sign_in(user)
    cookies["access_token"] = AccessToken.issue(user)
  end

  # Cookie を明示して送る（時刻を進めるテストでは、テストの Cookie 入れが期限切れとして送らなくなるため）
  def cookie_header(**values)
    { "Cookie" => values.map { |name, value| "#{name}=#{value}" }.join("; ") }
  end
end

RSpec.configure do |config|
  config.include AuthHelpers, type: :request
end
