# すべての API の土台（detailed-design.md 4.1。CSRF の書き方は試して確かめた形なので、勝手に変えない）
class ApplicationController < ActionController::API
  include ActionController::Cookies
  include ActionController::RequestForgeryProtection
  # ★下の rescue_from（CSRF）より前に読み込むこと。後にすると StandardError が先に当たり、403 が 500 になる
  include ApiErrors

  protect_from_forgery with: :exception, store: :cookie   # 本物のトークンは暗号化した HttpOnly の Cookie「csrf_token」
  self.forgery_protection_origin_check = true             # 送り元（Origin）も確かめる。モジュールを足すと false に戻るのでここで有効に
  self.allow_forgery_protection =                         # モジュールを足すと true に戻るので、環境の設定（test.rb は false）を効かせる
    Rails.configuration.action_controller.allow_forgery_protection != false
  before_action :underscore_params_keys                   # camelCase → snake_case（2.2）
  include Authentication                                  # ログインの確かめ（CSRF の確かめのあと）
  after_action :write_csrf_cookies

  rescue_from ActionController::InvalidAuthenticityToken do
    write_csrf_cookies                                    # 断るときも新しいトークンを渡す（画面は1回だけやり直せる）
    render json: { code: "CSRF_TOKEN_INVALID", message: "画面を再読み込みしてから、もう一度お試しください", errors: [] },
           status: :forbidden
  end

  private

  # Rails は「セッションが無効なら確かめを省く」。セッションがなくても必ず確かめる
  def protect_against_forgery?
    allow_forgery_protection
  end

  def underscore_params_keys
    self.params = params.deep_transform_keys { |key| key.to_s.underscore }
  end

  def write_csrf_cookies
    cookies["XSRF-TOKEN"] = { value: form_authenticity_token, same_site: :lax, secure: request.ssl? } # 画面が読める
    commit_csrf_token(request) # 本物のトークンを Cookie に保存（ふつうはセッションの仕組みが呼ぶ）
  end
end
