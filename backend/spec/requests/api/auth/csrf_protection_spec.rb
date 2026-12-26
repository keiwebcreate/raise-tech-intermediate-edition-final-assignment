require "rails_helper"

# CSRF の守り（detailed-design.md 4.2・9章 #2）。テストの初期は無効なので、この spec だけ有効にする
RSpec.describe "CSRF の守り", type: :request, openapi: false do
  around do |example|
    original = ApplicationController.allow_forgery_protection
    ApplicationController.allow_forgery_protection = true
    # 1つの例で同じ API を何回も呼ぶので、N+1 の見張り（Prosopite）は止める
    Prosopite.pause { example.run }
  ensure
    ApplicationController.allow_forgery_protection = original
  end

  let!(:user) { create(:user, email: "taro@example.com", password: "password123") }

  # 画面がするのと同じように、起動のときにトークンをもらう
  def fetch_token
    get "/api/auth/csrf"
    cookies["XSRF-TOKEN"]
  end

  def login(token, headers: {})
    post "/api/auth/login",
         params: { email: "taro@example.com", password: "password123" },
         headers: { "X-CSRF-Token" => token }.compact.merge(headers), as: :json
  end

  def expect_csrf_error
    expect(response).to have_http_status(:forbidden)
    expect(response.parsed_body).to eq(
      "code" => "CSRF_TOKEN_INVALID", "message" => "画面を再読み込みしてから、もう一度お試しください", "errors" => []
    )
  end

  it "トークンがあれば通る" do
    login(fetch_token)

    expect(response).to have_http_status(:ok)
  end

  it "トークンがない・でたらめは 403" do
    fetch_token

    login(nil)
    expect_csrf_error

    login("abc")
    expect_csrf_error
  end

  it "403 になる要求では、何も変わらない" do
    fetch_token

    expect do
      post "/api/auth/signup",
           params: { email: "new@example.com", password: "password123", username: "newuser", displayName: "新" },
           as: :json
    end.not_to change(User, :count)
    expect_csrf_error
  end

  it "別のブラウザでもらったトークンは 403" do
    stolen = fetch_token
    reset!
    fetch_token

    login(stolen)

    expect_csrf_error
  end

  it "ほかのサイトからの要求（Origin が違う）は 403" do
    login(fetch_token, headers: { "Origin" => "https://evil.example" })

    expect_csrf_error
  end

  it "同じサイトの Origin は通る" do
    login(fetch_token, headers: { "Origin" => "http://www.example.com" })

    expect(response).to have_http_status(:ok)
  end

  it "403 の返事に付いた新しいトークンで、やり直せる" do
    login(nil)
    expect_csrf_error

    login(cookies["XSRF-TOKEN"])

    expect(response).to have_http_status(:ok)
  end

  it "ログインの前のトークンは、ログインのあと使えない" do
    before = fetch_token
    login(before)

    post "/api/auth/logout", headers: { "X-CSRF-Token" => before }

    expect_csrf_error
  end

  it "ログアウトの前のトークンは、ログアウトのあと使えない" do
    login(fetch_token)
    before = cookies["XSRF-TOKEN"]
    post "/api/auth/logout", headers: { "X-CSRF-Token" => before }
    expect(response).to have_http_status(:no_content)

    login(before)

    expect_csrf_error
  end

  it "更新（refresh）にもトークンが要る" do
    login(fetch_token)

    post "/api/auth/refresh"
    expect_csrf_error

    post "/api/auth/refresh", headers: { "X-CSRF-Token" => cookies["XSRF-TOKEN"] }
    expect(response).to have_http_status(:no_content)
  end

  it "読むだけの GET には要らない" do
    login(fetch_token)

    get "/api/auth/me"

    expect(response).to have_http_status(:ok)
  end
end
