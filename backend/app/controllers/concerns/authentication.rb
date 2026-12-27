# ログインの確かめ（authentication.md 4.4）。すべての API に効く。
# 公開する API だけ skip_before_action :authenticate!, only: [ ... ] で外す
module Authentication
  extend ActiveSupport::Concern

  included do
    before_action :authenticate!
  end

  private

  attr_reader :current_user

  # Cookie のアクセストークンが正しく、その人がまだいれば通す（退会した人のトークンは断る）
  def authenticate!
    user_id = AccessToken.user_id_from(cookies["access_token"])
    @current_user = user_id && User.find_by(id: user_id)
    raise ApiError.unauthenticated unless @current_user

    # 画面を開いている人（X-User-Id）と違えば断る。断るためだけに使い、だれかを決めるのには使わない
    expected_user_id = request.headers["X-User-Id"]
    raise ApiError.user_changed if expected_user_id && expected_user_id != @current_user.id.to_s
  end
end
