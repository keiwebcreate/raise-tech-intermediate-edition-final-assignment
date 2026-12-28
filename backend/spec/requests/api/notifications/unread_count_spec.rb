require "rails_helper"

RSpec.describe "通知の API：GET /api/notifications/unread_count", type: :request do
  include NotificationHelpers
  before do
    notification_people
    sign_in(@recipient)
  end

  it "自分の未読の数を count だけで返す" do
    notice
    notice
    notice(read_at: Time.current)
    notice(recipient: @other)
    get "/api/notifications/unread_count"
    expect(response).to have_http_status(:ok)
    expect(response.parsed_body).to eq("count" => 2)
  end

  it "0件なら 0", openapi: false do
    get "/api/notifications/unread_count"
    expect(response).to have_http_status(:ok)
    expect(response.parsed_body).to eq("count" => 0)
  end

  it "他人の recipientId を送っても、自分の未読だけを数える", openapi: false do
    notice
    create_list(:notification, 3, recipient: @other, actor: @actor)

    get "/api/notifications/unread_count", params: { recipientId: @other.id }

    expect(response).to have_http_status(:ok)
    expect(response.parsed_body).to eq("count" => 1)
  end

  it "90日前を含み、1秒古いもの・既読・ほかの人のものは数えない", openapi: false do
    freeze_time do
      notice(created_at: 90.days.ago)
      notice(created_at: 90.days.ago - 1.second)
      notice(read_at: Time.current)
      notice(recipient: @other)
      get "/api/notifications/unread_count"
      expect(response).to have_http_status(:ok)
      expect(response.parsed_body).to eq("count" => 1)
    end
  end

  [ 99, 100, 101, 120 ].each do |count|
    it "未読#{count}件を100まで数え、100以上では SQL にも LIMIT 100 がある", openapi: false do
      create_list(:notification, count, recipient: @recipient, actor: nil)
      queries = recorded_sql { get "/api/notifications/unread_count" }
      expect(response).to have_http_status(:ok)
      expect(response.parsed_body).to eq("count" => [ count, 100 ].min)
      expect(queries.grep(/SELECT.*`notifications`/i).join(" ")).to match(/LIMIT 100\b/i) if count >= 100
    end
  end

  it "ログインなしは 401" do
    cookies.delete("access_token")
    get "/api/notifications/unread_count"
    expect(response).to have_http_status(:unauthorized)
    expect(response.parsed_body["code"]).to eq("UNAUTHENTICATED")
  end

  it "画面の人が違えば 409" do
    get "/api/notifications/unread_count", headers: { "X-User-Id" => @other.id.to_s }
    expect(response).to have_http_status(:conflict)
    expect(response.parsed_body["code"]).to eq("USER_CHANGED")
  end
end
