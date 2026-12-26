require "rails_helper"

# すべての API の土台（detailed-design.md 2.5・4.1）。テスト用の小さなコントローラーで確かめる
RSpec.describe ApplicationController, type: :controller do
  controller do
    skip_before_action :authenticate!, only: :index

    def index
      case params[:kind]
      when "boom" then raise "taro@example.com の保存に失敗"
      when "missing" then params.require(:nothing)
      when "bad" then raise ActionController::BadRequest
      when "not_found" then User.find(0)
      when "invalid" then User.create!(email: "x")
      when "api" then raise ApiError.too_many_login_attempts
      when "api_field" then raise ApiError.validation(field: "status", message: "状態を選んでください")
      end
    end

    def show
      render json: { id: current_user.id }
    end
  end

  def body
    response.parsed_body
  end

  describe "エラーの形" do
    # 本番のログレベル（info）で出るものを全部集める（Rails 自身が出す行も含む）
    def capture_info_log
      io = StringIO.new
      logger = ActiveSupport::Logger.new(io, level: :info)
      Rails.logger.broadcast_to(logger)
      yield
      io.string.force_encoding(Encoding::UTF_8)
    ensure
      Rails.logger.stop_broadcasting_to(logger)
    end

    it "思っていなかった例外は 500 で、例外の文は返事にもログにも出さない" do
      log = capture_info_log { get :index, params: { kind: "boom" } }

      expect(response).to have_http_status(:internal_server_error)
      expect(body).to eq("code" => "INTERNAL_ERROR", "message" => "エラーが起きました。時間をおいて再度お試しください", "errors" => [])
      # 名前と場所は残る
      expect(log).to include("rescue_from handled RuntimeError", "application_controller_spec.rb")
      expect(log + response.body).not_to include("taro@example.com")
    end

    it "足りない値は 400" do
      get :index, params: { kind: "missing" }

      expect(response).to have_http_status(:bad_request)
      expect(body).to include("code" => "BAD_REQUEST", "errors" => [])
    end

    it "形のおかしい要求は 400" do
      get :index, params: { kind: "bad" }

      expect(response).to have_http_status(:bad_request)
      expect(body["code"]).to eq("BAD_REQUEST")
    end

    it "ないものは 404" do
      get :index, params: { kind: "not_found" }

      expect(response).to have_http_status(:not_found)
      expect(body).to eq("code" => "NOT_FOUND", "message" => "ページが見つかりません", "errors" => [])
    end

    it "入力の誤りは 422 で、項目は camelCase、1項目に文言は1つ" do
      get :index, params: { kind: "invalid" }

      expect(response).to have_http_status(:unprocessable_content)
      expect(body).to include("code" => "VALIDATION_ERROR", "message" => "入力内容を確認してください")
      expect(body["errors"].map { |error| error["field"] }).to contain_exactly("email", "password", "username", "displayName")
      expect(body["errors"]).to include("field" => "displayName", "message" => "表示名を入力してください")
    end

    it "ApiError はその状態コード・code・文言で返す" do
      get :index, params: { kind: "api" }

      expect(response).to have_http_status(:too_many_requests)
      expect(body).to eq("code" => "TOO_MANY_LOGIN_ATTEMPTS", "message" => "しばらくしてから再度お試しください", "errors" => [])
    end

    it "ApiError が項目の誤りを持つときは errors で返す" do
      get :index, params: { kind: "api_field" }

      expect(response).to have_http_status(:unprocessable_content)
      expect(body).to eq("code" => "VALIDATION_ERROR", "message" => "入力内容を確認してください",
                         "errors" => [ { "field" => "status", "message" => "状態を選んでください" } ])
    end
  end

  describe "ログインの確かめ（authenticate!）" do
    let(:user) { create(:user) }

    def show_with(token)
      request.cookies["access_token"] = token if token
      get :show, params: { id: 1 }
    end

    def expect_unauthenticated
      expect(response).to have_http_status(:unauthorized)
      expect(body["code"]).to eq("UNAUTHENTICATED")
    end

    it "正しいアクセストークンなら通る" do
      show_with(AccessToken.issue(user))

      expect(response).to have_http_status(:ok)
      expect(body["id"]).to eq(user.id)
    end

    it "Cookie がなければ 401" do
      show_with(nil)

      expect_unauthenticated
    end

    it "期限切れは 401" do
      token = AccessToken.issue(user)
      travel 16.minutes

      show_with(token)

      expect_unauthenticated
    end

    it "退会などでいないユーザーは 401" do
      token = AccessToken.issue(user)
      user.destroy!

      show_with(token)

      expect_unauthenticated
    end
  end
end
