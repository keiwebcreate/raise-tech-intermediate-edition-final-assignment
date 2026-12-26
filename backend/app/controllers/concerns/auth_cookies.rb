# ログインの Cookie（detailed-design.md 4.3）。どちらも HttpOnly・SameSite=Lax、HTTPS のときは Secure
module AuthCookies
  extend ActiveSupport::Concern

  ACCESS_COOKIE = "access_token".freeze
  REFRESH_COOKIE = "refresh_token".freeze
  # 送る範囲。リフレッシュトークンはログイン関係の API にだけ送る。消すときも同じ Path を指定する
  ACCESS_PATH = "/api".freeze
  REFRESH_PATH = "/api/auth".freeze

  private

  def set_auth_cookies(user, refresh_token)
    set_auth_cookie(ACCESS_COOKIE, AccessToken.issue(user), ACCESS_PATH, AccessToken::LIFETIME)
    set_auth_cookie(REFRESH_COOKIE, refresh_token, REFRESH_PATH, RefreshToken::LIFETIME)
  end

  def clear_auth_cookies
    cookies.delete(ACCESS_COOKIE, path: ACCESS_PATH)
    cookies.delete(REFRESH_COOKIE, path: REFRESH_PATH)
  end

  def set_auth_cookie(name, value, path, lifetime)
    cookies[name] = {
      value: value, path: path, expires: lifetime.from_now,
      httponly: true, same_site: :lax, secure: request.ssl?
    }
  end
end
