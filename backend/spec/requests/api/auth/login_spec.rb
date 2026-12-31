require "rails_helper"

RSpec.describe "認証の API：ログイン", type: :request do
  # ログインの失敗の回数はキャッシュに持つ。テストの初期は何も覚えないので、この spec だけメモリにする
  around do |example|
    original = Rails.cache
    Rails.cache = ActiveSupport::Cache::MemoryStore.new
    example.run
  ensure
    Rails.cache = original
  end

  let!(:user) { create(:user, email: "taro@example.com", password: "password123", username: "taro") }

  def login(email: "taro@example.com", password: "password123", ip: "198.51.100.1")
    post "/api/auth/login", params: { email: email, password: password }, headers: { "REMOTE_ADDR" => ip }, as: :json
  end

  # 同じ要求をくり返すので、N+1 の見張り（Prosopite）は止める
  def fail_times(count, **options)
    Prosopite.pause { count.times { login(password: "wrong-password", **options) } }
  end

  def expect_invalid_credentials
    expect(response).to have_http_status(:unauthorized)
    expect(response.parsed_body).to eq(
      "code" => "INVALID_CREDENTIALS", "message" => "メールアドレスまたはパスワードが正しくありません", "errors" => []
    )
    expect(set_cookie_line("access_token")).to be_nil
    expect(set_cookie_line("refresh_token")).to be_nil
  end

  describe "POST /api/auth/login" do
    it "200 と自分の情報を返して、ログインの Cookie を付ける" do
      login

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body).to eq(
        "id" => user.id, "username" => "taro", "displayName" => user.display_name, "iconUrl" => nil,
        "email" => "taro@example.com"
      )
      expect(AccessToken.user_id_from(set_cookie_value("access_token"))).to eq(user.id)
      expect(set_cookie_value("refresh_token")).to be_present
    end

    it "メールアドレスは大文字・小文字を区別しない", openapi: false do
      login(email: " TARO@Example.com ")

      expect(response).to have_http_status(:ok)
    end

    it "パスワードが違うと 401" do
      login(password: "wrong-password")

      expect_invalid_credentials
    end

    it "登録されていない・空・NUL 文字も、同じ 401", openapi: false do
      [
        { email: "nobody@example.com" }, { email: "" }, { password: "" }, { password: "password123\u0000" },
        { email: "nobody@example.com", password: "password123\u0000" }
      ].each do |options|
        Prosopite.pause { login(**options) }

        expect_invalid_credentials
      end

      post "/api/auth/login", params: {}, as: :json
      expect_invalid_credentials
    end

    it "失敗が10回あると、正しいパスワードでも 429" do
      fail_times(10)
      expect(response).to have_http_status(:unauthorized)

      login

      expect(response).to have_http_status(:too_many_requests)
      expect(response.parsed_body).to eq(
        "code" => "TOO_MANY_LOGIN_ATTEMPTS", "message" => "しばらくしてから再度お試しください", "errors" => []
      )
      expect(set_cookie_line("access_token")).to be_nil
    end

    it "失敗が9回なら、正しいパスワードで入れる。成功は数えない", openapi: false do
      fail_times(9)
      Prosopite.pause { 3.times { login } }
      expect(response).to have_http_status(:ok)

      fail_times(1)
      login

      expect(response).to have_http_status(:too_many_requests)
    end

    it "回数は接続元ごとに数える", openapi: false do
      fail_times(10)

      login(ip: "198.51.100.2")

      expect(response).to have_http_status(:ok)
    end

    it "同じ /64 で住所を変えて10回失敗しても、別住所の正しいパスワードは 429", openapi: false do
      Prosopite.pause do
        10.times do |index|
          login(password: "wrong-password", ip: "2001:db8:1:2::#{index + 1}")
          expect(response).to have_http_status(:unauthorized)
        end

        login(ip: "2001:DB8:1:2::99")

        expect(response).to have_http_status(:too_many_requests)
        expect(response.parsed_body).to eq(
          "code" => "TOO_MANY_LOGIN_ATTEMPTS", "message" => "しばらくしてから再度お試しください", "errors" => []
        )
        expect(set_cookie_line("access_token")).to be_nil
        expect(set_cookie_line("refresh_token")).to be_nil
      end
    end

    it "最初の失敗から15分たつと戻る（失敗を重ねても延びない）", openapi: false do
      freeze_time
      fail_times(1)
      travel 14.minutes
      fail_times(9)
      travel 1.minute - 1.second
      login
      expect(response).to have_http_status(:too_many_requests)

      travel 2.seconds
      login

      expect(response).to have_http_status(:ok)
    end
  end
end
