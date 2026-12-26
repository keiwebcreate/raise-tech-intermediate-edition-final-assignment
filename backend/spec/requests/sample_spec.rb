require "rails_helper"

# 使い捨て：仕様書の確認が効くことを確かめるためだけのテスト（確かめたら消す）
RSpec.describe "見本の API", type: :request do
  it "GET /api/sample は見本を返す" do
    get "/api/sample"

    expect(response).to have_http_status(:ok)
  end
end
