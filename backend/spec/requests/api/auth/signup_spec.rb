require "rails_helper"

RSpec.describe "認証の API：新規登録", type: :request do
  let(:params) do
    { email: "Taro@Example.com", password: "password123", username: "Taro", displayName: "山田太郎" }
  end

  def signup(body = params)
    post "/api/auth/signup", params: body, as: :json
  end

  def error_messages
    response.parsed_body["errors"].to_h { |error| [ error["field"], error["message"] ] }
  end

  describe "POST /api/auth/signup" do
    it "201 と自分の情報を返し、登録する" do
      expect { signup }.to change(User, :count).by(1).and change(RefreshToken, :count).by(1)

      user = User.last
      expect(response).to have_http_status(:created)
      # パスワードのハッシュなど、ほかの項目は返さない
      expect(response.parsed_body).to eq(
        "id" => user.id, "username" => "taro", "displayName" => "山田太郎", "iconUrl" => nil, "email" => "taro@example.com"
      )
    end

    it "そのままログインした状態になる（Cookie が2つ付く）", openapi: false do
      freeze_time do
        signup

        user = User.last
        expect(AccessToken.user_id_from(set_cookie_value("access_token"))).to eq(user.id)
        expect(set_cookie_attributes("access_token"))
          .to include("path=/api", "httponly", "samesite=lax", "expires=#{15.minutes.from_now.httpdate.downcase}")
        expect(set_cookie_attributes("refresh_token"))
          .to include("path=/api/auth", "httponly", "samesite=lax", "expires=#{7.days.from_now.httpdate.downcase}")
        expect(user.refresh_tokens.sole.token_hash).to eq(Digest::SHA256.hexdigest(set_cookie_value("refresh_token")))
      end
    end

    it "入力の誤りは 422 で、項目ごとの文言を返す" do
      signup(email: "taro", password: "short", username: "a-b", displayName: "　")

      expect(response).to have_http_status(:unprocessable_content)
      expect(response.parsed_body["code"]).to eq("VALIDATION_ERROR")
      expect(error_messages).to eq(
        "email" => "メールアドレスの形式で入力してください",
        "password" => "パスワードは8〜64文字の半角英数字・記号で入力してください",
        "username" => "ユーザー名は3〜15文字の半角英数字と _ で入力してください",
        "displayName" => "表示名を入力してください"
      )
      expect(set_cookie_line("access_token")).to be_nil
    end

    it "項目が足りなくても、文字列でなくても 422", openapi: false do
      [ {}, { email: [ "a@example.com" ], password: { a: 1 }, username: nil, displayName: false } ].each do |body|
        signup(body)

        expect(response).to have_http_status(:unprocessable_content), body.inspect
        expect(error_messages.keys).to include("email", "password", "username")
      end
    end

    it "登録済みのメールアドレス・ユーザー名（大文字違いも）は 422", openapi: false do
      create(:user, email: "taro@example.com", username: "taro")

      expect { signup }.not_to change(User, :count)

      expect(response).to have_http_status(:unprocessable_content)
      expect(error_messages).to eq(
        "email" => "このメールアドレスは登録済みです",
        "username" => "このユーザー名は使われています"
      )
    end
  end
end
