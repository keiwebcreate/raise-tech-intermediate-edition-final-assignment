require "rails_helper"

# 退会（docs/plan/107-account-deletion-api.md の「受け渡しの形」2・authentication.md 8章）
RSpec.describe "認証の API：退会", :memory_cache, type: :request do
  include AccountDeletionHelpers

  # ログに出ていないかを探すので、ほかの数とたまたま同じにならない大きな id にする
  let!(:user) do
    create(:user, id: 870_123_456, email: "leaver-pon@example.com", password: "password123",
                  username: "leaver_pon", display_name: "退会ぽん太", icon_image_key: "icons/leaver.webp")
  end
  let!(:other) do
    create(:user, email: "other@example.com", password: "otherpass123", username: "other_one")
  end
  let!(:medium) { create(:post_medium, post: create(:post, user: user), s3_key: "posts/2026/12/leaver.webp") }

  let(:ip) { "198.51.100.7" }
  let(:wrong_password) do
    { "code" => "VALIDATION_ERROR", "message" => "入力内容を確認してください",
      "errors" => [ { "field" => "password", "message" => "パスワードが正しくありません" } ] }
  end
  let(:too_many) do
    { "code" => "TOO_MANY_LOGIN_ATTEMPTS", "message" => "しばらくしてから再度お試しください", "errors" => [] }
  end

  def withdraw(params = { password: "password123" }, as_user: user, from: ip, headers: {})
    sign_in(as_user) if as_user
    post "/api/auth/withdraw", params: params, headers: { "REMOTE_ADDR" => from }.merge(headers), as: :json
  end

  def login(password, from: ip)
    post "/api/auth/login", params: { email: "leaver-pon@example.com", password: password },
                            headers: { "REMOTE_ADDR" => from }, as: :json
  end

  # 同じ要求をくり返すので、N+1 の見張り（Prosopite）は止める
  def fail_logins(count, from: ip)
    Prosopite.pause { count.times { login("wrong-password", from: from) } }
  end

  # ログインと同じ鍵で数える（LoginAttemptLimiter）
  def failures(from: ip)
    Rails.cache.read("login_failures:#{from}").to_i
  end

  def with_csrf
    original = ApplicationController.allow_forgery_protection
    ApplicationController.allow_forgery_protection = true
    Prosopite.pause { yield }
  ensure
    ApplicationController.allow_forgery_protection = original
  end

  def expect_kept
    expect(User.where(id: user.id)).to exist
    expect(PostMedium.where(id: medium.id)).to exist
    expect(scheduled_s3_keys).to eq([])
  end

  def expect_cookies_kept
    expect(set_cookie_line("access_token")).to be_nil
    expect(set_cookie_line("refresh_token")).to be_nil
  end

  before { ActiveJob::Base.queue_adapter.enqueued_jobs.clear }

  describe "POST /api/auth/withdraw" do
    it "204 で、本人を消して、2つの Cookie を消す" do
      cookies["refresh_token"] = RefreshToken.issue_for(user)

      withdraw

      expect(response).to have_http_status(:no_content)
      expect(response.body).to be_empty
      expect(cookie_cleared?("access_token")).to be(true)
      expect(cookie_cleared?("refresh_token")).to be(true)
      # 消すときも、付けたときと同じ Path にしないと消えない
      expect(set_cookie_attributes("access_token")).to include("path=/api")
      expect(set_cookie_attributes("refresh_token")).to include("path=/api/auth")
      expect_user_gone(user.id)
      expect(User.where(id: other.id)).to exist
      expect(scheduled_s3_keys).to contain_exactly("posts/2026/12/leaver.webp", "icons/leaver.webp")
      expect(failures).to eq(0)
    end

    it "パスワードが違うと 422 で、何も消さず、Cookie もそのまま" do
      refresh_token = RefreshToken.issue_for(user)
      cookies["refresh_token"] = refresh_token

      withdraw({ password: "wrong-password" })

      expect(response).to have_http_status(:unprocessable_content)
      expect(response.parsed_body).to eq(wrong_password)
      expect_cookies_kept
      expect_kept
      expect(RefreshToken.find_by!(token_hash: Digest::SHA256.hexdigest(refresh_token)).revoked_at).to be_nil
      expect(failures).to eq(1)
    end

    it "失敗が10回たまっていると、正しいパスワードでも 429 で、何も消さない" do
      fail_logins(10)

      withdraw

      expect(response).to have_http_status(:too_many_requests)
      expect(response.parsed_body).to eq(too_many)
      expect_cookies_kept
      expect_kept
    end

    it "空・ない・文字でない・NUL 文字を含むパスワードは、422 で、1回ずつ失敗に数える", openapi: false do
      cases = [ { password: "" }, {}, { password: nil }, { password: [ "password123" ] },
                { password: { value: "password123" } }, { password: true }, { password: "password123\u0000" } ]
      cases.each_with_index do |params, index|
        from = "198.51.100.#{100 + index}"

        Prosopite.pause { withdraw(params, from: from) }

        expect(response).to have_http_status(:unprocessable_content), "送ったもの: #{params.inspect}"
        expect(response.parsed_body).to eq(wrong_password)
        expect(failures(from: from)).to eq(1), "数えた回数が違う: #{params.inspect}"
        expect_cookies_kept
      end
      expect_kept
    end

    it "数のパスワードは、文字にすれば合う値でも 422", openapi: false do
      numeric = create(:user, password: "12345678")

      withdraw({ password: 12_345_678 }, as_user: numeric)

      expect(response).to have_http_status(:unprocessable_content)
      expect(response.parsed_body).to eq(wrong_password)
      expect(failures).to eq(1)
      expect(User.where(id: numeric.id)).to exist
    end

    it "ログインの失敗と合わせて数える。9回と退会の失敗1回で、次は退会もログインも 429", openapi: false do
      fail_logins(9)
      withdraw({ password: "wrong-password" })
      expect(response).to have_http_status(:unprocessable_content)

      Prosopite.pause { withdraw }
      expect(response).to have_http_status(:too_many_requests)

      Prosopite.pause { login("password123") }
      expect(response).to have_http_status(:too_many_requests)
      expect_kept
    end

    it "同じ /64 のログイン9回と退会1回の失敗で、別住所の退会もログインも 429 で何も消さない", openapi: false do
      Prosopite.pause do
        refresh_token = RefreshToken.issue_for(user)
        cookies["refresh_token"] = refresh_token
        9.times do |index|
          login("wrong-password", from: "2001:db8:1:2::#{index + 1}")
          expect(response).to have_http_status(:unauthorized)
        end
        withdraw({ password: "wrong-password" }, from: "2001:db8:1:2::10")
        expect(response).to have_http_status(:unprocessable_content)
        expect(response.parsed_body).to eq(wrong_password)

        # 両方の返事と保持を確認するため、片方が違っても最後まで確かめる
        aggregate_failures do
          withdraw(from: "2001:DB8:1:2::11")
          expect(response).to have_http_status(:too_many_requests)
          expect(response.parsed_body).to eq(too_many)
          expect_cookies_kept
          expect_kept

          login("password123", from: "2001:db8:1:2::12")
          expect(response).to have_http_status(:too_many_requests)
          expect(response.parsed_body).to eq(too_many)
          expect_kept
          expect(User.where(id: other.id)).to exist
          expect(RefreshToken.find_by(token_hash: Digest::SHA256.hexdigest(refresh_token))&.revoked_at).to be_nil
          expect(RefreshToken.where(token_hash: Digest::SHA256.hexdigest(refresh_token))).to exist
        end
      end
    end

    it "退会の失敗が10回で、同じ接続元のログインも 429。ほかの接続元は使える", openapi: false do
      Prosopite.pause { 10.times { withdraw({ password: "wrong-password" }) } }
      expect(response).to have_http_status(:unprocessable_content)

      Prosopite.pause { login("password123") }
      expect(response).to have_http_status(:too_many_requests)

      Prosopite.pause { login("password123", from: "198.51.100.8") }
      expect(response).to have_http_status(:ok)
    end

    it "失敗が9回なら、正しいパスワードで退会できる", openapi: false do
      fail_logins(9)

      withdraw

      expect(response).to have_http_status(:no_content)
      expect_user_gone(user.id)
    end

    it "429 のときは、パスワードの計算（bcrypt）をしない", openapi: false do
      fail_logins(10)
      expect(BCrypt::Engine).not_to receive(:hash_secret)

      withdraw

      expect(response).to have_http_status(:too_many_requests)
    end

    it "パスワードの確かめは、トランザクションの外でする", openapi: false do
      connection = ActiveRecord::Base.connection
      outside = connection.open_transactions
      depths = []
      allow(BCrypt::Engine).to receive(:hash_secret).and_wrap_original do |original, *arguments|
        depths << connection.open_transactions
        original.call(*arguments)
      end

      withdraw

      expect(response).to have_http_status(:no_content)
      expect(depths).not_to be_empty
      expect(depths).to all(eq(outside))
    end

    it "email や userId を送っても、本人だけを消す", openapi: false do
      withdraw({ password: "password123", email: other.email, userId: other.id, user_id: other.id,
                 id: other.id, username: other.username })

      expect(response).to have_http_status(:no_content)
      expect(User.where(id: other.id)).to exist
      expect(User.where(id: user.id)).to be_empty
    end

    it "ほかの人の email とパスワードを送っても、422 で、だれも消さない", openapi: false do
      withdraw({ password: "otherpass123", email: other.email, userId: other.id })

      expect(response).to have_http_status(:unprocessable_content)
      expect(User.where(id: [ user.id, other.id ]).count).to eq(2)
    end

    it "ログインしていなければ、上限に達していても 401", openapi: false do
      fail_logins(10)

      withdraw(as_user: nil)

      expect(response).to have_http_status(:unauthorized)
      expect(response.parsed_body["code"]).to eq("UNAUTHENTICATED")
      expect_kept
    end

    it "X-User-Id が違えば 409 で、何も消さず、失敗にも数えない", openapi: false do
      withdraw({ password: "wrong-password" }, headers: { "X-User-Id" => other.id.to_s })

      expect(response).to have_http_status(:conflict)
      expect(response.parsed_body["code"]).to eq("USER_CHANGED")
      expect(failures).to eq(0)
      expect_kept
      expect(User.where(id: other.id)).to exist
    end

    it "X-User-Id が違えば、上限に達していても 409", openapi: false do
      fail_logins(10)

      withdraw(headers: { "X-User-Id" => other.id.to_s })

      expect(response).to have_http_status(:conflict)
      expect(response.parsed_body["code"]).to eq("USER_CHANGED")
      expect_kept
    end

    it "X-User-Id が本人なら、退会できる", openapi: false do
      withdraw(headers: { "X-User-Id" => user.id.to_s })

      expect(response).to have_http_status(:no_content)
    end

    it "CSRF のトークンがなければ 403 で、何も消さない。ログインしていなくても 403", openapi: false do
      with_csrf do
        withdraw
        expect(response).to have_http_status(:forbidden)
        expect(response.parsed_body["code"]).to eq("CSRF_TOKEN_INVALID")

        cookies.delete("access_token")
        withdraw(as_user: nil)
        expect(response).to have_http_status(:forbidden)
      end
      expect_kept
    end

    it "退会のあと、前の CSRF のトークンは使えず、新しいトークンで登録できる", openapi: false do
      with_csrf do
        get "/api/auth/csrf"
        before = cookies["XSRF-TOKEN"]

        withdraw(headers: { "X-CSRF-Token" => before })
        expect(response).to have_http_status(:no_content)
        after = cookies["XSRF-TOKEN"]
        expect(after).to be_present
        expect(after).not_to eq(before)

        signup = { email: "new@example.com", password: "password123", username: "new_one", displayName: "新" }
        post "/api/auth/signup", params: signup, headers: { "X-CSRF-Token" => before }, as: :json
        expect(response).to have_http_status(:forbidden)

        post "/api/auth/signup", params: signup, headers: { "X-CSRF-Token" => cookies["XSRF-TOKEN"] }, as: :json
        expect(response).to have_http_status(:created)
      end
    end

    it "途中で失敗すると 500 で、何も消さず、Cookie もそのまま", openapi: false do
      refresh_token = RefreshToken.issue_for(user)
      cookies["refresh_token"] = refresh_token
      allow(EventParticipationService).to receive(:withdraw_all).and_raise("途中で失敗")

      withdraw

      expect(response).to have_http_status(:internal_server_error)
      expect(response.parsed_body).to eq("code" => "INTERNAL_ERROR",
                                         "message" => "エラーが起きました。時間をおいて再度お試しください", "errors" => [])
      expect_cookies_kept
      expect_kept
      expect(RefreshToken.find_by!(token_hash: Digest::SHA256.hexdigest(refresh_token)).revoked_at).to be_nil
    end

    it "退会のあと、前のアクセストークンもリフレッシュトークンも 401", openapi: false do
      access = AccessToken.issue(user)
      refresh = RefreshToken.issue_for(user)
      withdraw
      expect(response).to have_http_status(:no_content)

      Prosopite.pause { get "/api/auth/me", headers: cookie_header(access_token: access) }
      expect(response).to have_http_status(:unauthorized)

      Prosopite.pause { post "/api/auth/refresh", headers: cookie_header(refresh_token: refresh) }
      expect(response).to have_http_status(:unauthorized)
    end

    it "すぐに同じメールアドレスとユーザー名で登録でき、前のデータは見えない", openapi: false do
      create(:bookshelf_entry, user: user)
      create(:follow, follower: other, following: user)
      create(:group, owner: user)
      withdraw
      expect(response).to have_http_status(:no_content)

      # テストの Cookie は Path が / で、サーバーが /api で消しても残るため、古いものを消す
      cookies.delete("access_token")

      Prosopite.pause do
        post "/api/auth/signup", params: { email: "leaver-pon@example.com", password: "password123",
                                           username: "leaver_pon", displayName: "新しい人" }, as: :json
        expect(response).to have_http_status(:created)
        expect(response.parsed_body["id"]).not_to eq(user.id)

        %w[posts bookshelf followers following].each do |list|
          get "/api/users/leaver_pon/#{list}"
          expect(response.parsed_body["items"]).to eq([]), "#{list} に前のデータがある"
        end
        get "/api/auth/withdrawal_preview"
        expect(response.parsed_body).to eq("groups" => [], "hostedEvents" => [], "applications" => [])
      end
    end

    # 204・422・500 のどれでも、本番で出るログに本人の情報を残さない
    [ [ "204", "password123", false, :no_content ], [ "422", "wrong-secret-9", false, :unprocessable_content ],
      [ "500", "password123", true, :internal_server_error ] ].each do |name, password, fail_midway, status|
      it "#{name} のログに、id・メールアドレス・パスワードを出さない", openapi: false do
        allow(EventParticipationService).to receive(:withdraw_all).and_raise("途中で失敗") if fail_midway

        log = capture_info_log { withdraw({ password: password }) }

        expect(response).to have_http_status(status)
        # このリクエストのログが取れていることを確かめてから、本人の情報がないことを見る
        expect(log).to include("/api/auth/withdraw", "Completed #{response.status}")
        expect(log).not_to include(user.id.to_s, "leaver-pon@example.com", password)
      end
    end
  end
end
