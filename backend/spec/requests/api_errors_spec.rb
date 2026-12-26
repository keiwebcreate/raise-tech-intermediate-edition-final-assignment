require "rails_helper"

# どの API にも当てはまらない要求（detailed-design.md 2.5）。仕様書（OpenAPI）には入れない
RSpec.describe "API にない URL と、壊れた要求", type: :request, openapi: false do
  it "ログインしていなくても、ない URL は 404 の JSON" do
    get "/api/no_such/path"

    expect(response).to have_http_status(:not_found)
    expect(response.parsed_body).to eq("code" => "NOT_FOUND", "message" => "ページが見つかりません", "errors" => [])
  end

  it "CSRF の守りが有効でも、ない URL への POST は 403 ではなく 404" do
    original = ApplicationController.allow_forgery_protection
    ApplicationController.allow_forgery_protection = true

    post "/api/no_such", params: {}, as: :json

    expect(response).to have_http_status(:not_found)
  ensure
    ApplicationController.allow_forgery_protection = original
  end

  it "壊れた JSON は 400" do
    post "/api/no_such", params: "{ broken", headers: { "CONTENT_TYPE" => "application/json" }

    expect(response).to have_http_status(:bad_request)
  end
end
