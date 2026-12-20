require "rails_helper"

# ヘルスチェック（/up）。ALB が本番の Rails の状態を見る URL（infrastructure.md 4章）。
# Rails が最初から持っている。アプリが起動していれば 200。仕様書（OpenAPI）には入れない。
RSpec.describe "ヘルスチェック", type: :request, openapi: false do
  it "GET /up は 200 を返す" do
    get "/up"

    expect(response).to have_http_status(:ok)
  end
end
