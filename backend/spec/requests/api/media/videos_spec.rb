require "rails_helper"

RSpec.describe "動画のアップロード URL", type: :request, openapi: { tags: [ "Api::Media" ] } do
  let(:user) { create(:user) }

  after { expect(MediaStorage.client.api_requests).to be_empty }

  it "未ログインは 401" do
    post "/api/media/videos", params: { size: 1 }, as: :json
    expect(response).to have_http_status(:unauthorized)
  end

  context "ログイン済み" do
    before { sign_in(user) }

    [ 1, 100.megabytes ].each do |size|
      it "#{size} バイトはキーと15分の署名 URL を201で返す" do
        post "/api/media/videos", params: { size: size }, as: :json
        expect(response).to have_http_status(:created)
        body = response.parsed_body
        expect(body.keys).to contain_exactly("key", "uploadUrl")
        expect(body["key"]).to match(%r{\Atmp/#{user.id}/[0-9a-f]{32}\.mp4\z})
        uri = URI.parse(body["uploadUrl"])
        expect(uri.path).to end_with("/#{body['key']}")
        expect(URI.decode_www_form(uri.query).to_h).to include("X-Amz-Expires" => "900",
          "X-Amz-SignedHeaders" => "content-length;content-type;host")
      end
    end

    { "なし" => {}, "null" => { size: nil }, "0" => { size: 0 }, "負" => { size: -1 },
      "小数" => { size: 1.5 }, "文字" => { size: "1" }, "真偽" => { size: true },
      "配列" => { size: [ 1 ] }, "オブジェクト" => { size: { value: 1 } }, "超過" => { size: 100.megabytes + 1 } }.each do |name, params|
      it "size が#{name}なら同じ422" do
        post "/api/media/videos", params: params, as: :json
        expect(response).to have_http_status(:unprocessable_content)
        expect(response.parsed_body).to include("code" => "VALIDATION_ERROR",
          "errors" => [ { "field" => "size", "message" => "動画は100MB・2分20秒までです" } ])
      end
    end

    it "利用者が違えば USER_CHANGED の409" do
      post "/api/media/videos", params: { size: 1 }, as: :json, headers: { "X-User-Id" => (user.id + 1).to_s }
      expect(response).to have_http_status(:conflict)
      expect(response.parsed_body["code"]).to eq("USER_CHANGED")
    end

    context "CSRF有効" do
      around do |example|
        original = ApplicationController.allow_forgery_protection
        ApplicationController.allow_forgery_protection = true
        example.run
      ensure
        ApplicationController.allow_forgery_protection = original
      end

      it "トークンなしは403" do
        post "/api/media/videos", params: { size: 1 }, as: :json
        expect(response).to have_http_status(:forbidden)
      end

      it "正しいトークンなら201" do
        Prosopite.pause do
          get "/api/auth/csrf"
          post "/api/media/videos", params: { size: 1 }, as: :json, headers: { "X-CSRF-Token" => cookies["XSRF-TOKEN"] }
          expect(response).to have_http_status(:created)
        end
      end
    end
  end
end
