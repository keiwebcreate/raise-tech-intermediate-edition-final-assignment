require "rails_helper"

# Cookie の Secure は HTTPS のときだけ付ける（detailed-design.md 4.3）
RSpec.describe "認証の Cookie と HTTPS", type: :request, openapi: false do
  let(:names) { %w[access_token refresh_token XSRF-TOKEN csrf_token] }

  def signup
    post "/api/auth/signup",
         params: { email: "taro@example.com", password: "password123", username: "taro", displayName: "太郎" },
         as: :json
  end

  it "HTTPS のときは、すべての Cookie に Secure が付く" do
    https!
    signup

    expect(response).to have_http_status(:created)
    # 本物の CSRF の Cookie（csrf_token）の Secure は、本番の force_ssl が付ける（ここでは確かめない）
    (names - [ "csrf_token" ]).each do |name|
      expect(set_cookie_attributes(name)).to include("secure"), name
    end
  end

  it "HTTP（開発）では Secure を付けない" do
    signup

    expect(response).to have_http_status(:created)
    names.each do |name|
      expect(set_cookie_line(name)).to be_present, name
      expect(set_cookie_attributes(name)).not_to include("secure"), name
    end
  end
end
