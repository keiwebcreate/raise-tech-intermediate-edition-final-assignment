module Api
  # 認証の API（authentication.md 8章）。判断はモデルとサービスに書き、ここは受け渡しだけにする
  class AuthController < ApplicationController
    include AuthCookies

    # params に auth: {...} の写しが足されないようにする
    wrap_parameters false

    skip_before_action :authenticate!, only: %i[csrf signup login]

    # CSRF のトークンは after_action で付くので、ここでは何もしない
    def csrf
      head :no_content
    end

    def signup
      user = UserRegistration.call(**string_params(:email, :password, :username, :display_name))
      start_session(user)
      render json: MeResource.new(user).serialize, status: :created
    end

    def login
      user = Login.call(**string_params(:email, :password), ip: ClientIp.from(request))
      start_session(user)
      render json: MeResource.new(user).serialize
    end

    def me
      render json: MeResource.new(current_user).serialize
    end

    private

    # 足りない項目・文字列でない値は空の文字列にして、入力の決まりで断る
    def string_params(*names)
      permitted = params.permit(*names)
      names.index_with { |name| permitted[name].to_s }
    end

    def start_session(user)
      set_auth_cookies(user, RefreshToken.issue_for(user))
      # ログインの前に盗まれた CSRF トークンを使えなくする（detailed-design.md 4.2）
      reset_csrf_token(request)
    end
  end
end
