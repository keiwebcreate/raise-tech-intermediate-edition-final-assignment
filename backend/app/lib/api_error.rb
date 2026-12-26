# API がエラーを返すときの例外（detailed-design.md 2.5・11.4）
# 名前ごとにクラスを作らず、この1つに状態コード・code・文言を渡す。ApplicationController がまとめて JSON にする
class ApiError < StandardError
  attr_reader :status, :code

  def initialize(status:, code:, message:)
    super(message)
    @status = status
    @code = code
  end

  def self.unauthenticated
    new(status: :unauthorized, code: "UNAUTHENTICATED",
        message: "ログインの有効期限が切れました。もう一度ログインしてください")
  end

  def self.invalid_credentials
    new(status: :unauthorized, code: "INVALID_CREDENTIALS",
        message: "メールアドレスまたはパスワードが正しくありません")
  end

  def self.too_many_login_attempts
    new(status: :too_many_requests, code: "TOO_MANY_LOGIN_ATTEMPTS",
        message: "しばらくしてから再度お試しください")
  end

  def self.not_found(code: "NOT_FOUND", message: "ページが見つかりません")
    new(status: :not_found, code: code, message: message)
  end
end
