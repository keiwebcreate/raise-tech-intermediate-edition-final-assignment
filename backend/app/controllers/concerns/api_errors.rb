# 例外を決まった形の JSON にする（detailed-design.md 2.5・11.4）
# { code, message, errors: [ { field, message } ] }
module ApiErrors
  extend ActiveSupport::Concern

  included do
    # ★rescue_from は後に書いたものほど先に当たる。StandardError は必ず最初に書く
    rescue_from StandardError, with: :render_internal_error
    # 要求の形がおかしい（壊れた JSON・足りない値など）
    rescue_from ActionController::ParameterMissing, ActionController::BadRequest,
                ActionDispatch::Http::Parameters::ParseError,
                ActionDispatch::Http::MimeNegotiation::InvalidType, with: :render_bad_request
    rescue_from ActiveRecord::InvalidForeignKey, with: :render_foreign_key_error
    rescue_from ActiveRecord::RecordNotFound, with: :render_not_found
    rescue_from ActiveRecord::RecordInvalid, with: :render_validation_error
    rescue_from ApiError, with: :render_api_error
  end

  private

  def render_error(status:, code:, message:, errors: [])
    render json: { code: code, message: message, errors: errors }, status: status
  end

  def render_api_error(error)
    render_error(status: error.status, code: error.code, message: error.message, errors: error.errors)
  end

  def render_not_found
    render_api_error(ApiError.not_found)
  end

  def render_bad_request
    render_api_error(ApiError.bad_request)
  end

  # 保存の直前に退会した人の、別のタブからの操作は、本人の行を指せずに失敗する。そのときは 401。
  # ログインしていた人がまだいれば、ほかの原因なので 500
  def render_foreign_key_error(error)
    # クエリキャッシュには、退会の前の「本人がいる」が残っていることがある
    gone = current_user && User.uncached { !User.exists?(current_user.id) }
    gone ? render_api_error(ApiError.unauthenticated) : render_internal_error(error)
  end

  # 入力の誤りは 422。項目の名前は画面と同じ camelCase、1項目に文言は1つ
  def render_validation_error(error)
    errors = error.record.errors.group_by_attribute.map do |attribute, list|
      { field: attribute.to_s.camelize(:lower), message: list.first.message }
    end
    render_error(status: :unprocessable_content, code: "VALIDATION_ERROR",
                 message: "入力内容を確認してください", errors: errors)
  end

  # ログには例外の名前と場所だけを出す（DB のエラーの文にはメールアドレスが入ることがある。N-42）
  def render_internal_error(error)
    places = Rails.backtrace_cleaner.clean(error.backtrace.to_a).first(5).presence || error.backtrace.to_a.first(5)
    Rails.logger.error("#{error.class.name}\n#{places.join("\n")}")
    render_error(status: :internal_server_error, code: "INTERNAL_ERROR",
                 message: "エラーが起きました。時間をおいて再度お試しください")
  end
end
