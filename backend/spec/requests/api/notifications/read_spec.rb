require "rails_helper"

RSpec.describe "通知の API：POST /api/notifications/read", type: :request do
  include NotificationHelpers
  before do
    notification_people
    sign_in(@recipient)
  end

  def read_notifications(params = {}, headers: {}, **input)
    post "/api/notifications/read", params: params.merge(input), as: :json, headers: headers
  end

  it "自分の untilId 以下の未読だけを既読にし、readAt だけを返す" do
    freeze_time do
      first = notice
      previous = notice(read_at: 1.day.ago)
      last = notice
      newer = notice
      other = notice(recipient: @other)
      read_notifications(untilId: last.id)
      expect(response).to have_http_status(:ok)
      expect(response.parsed_body.keys).to eq([ "readAt" ])
      read_at = response.parsed_body.fetch("readAt")
      expect(Time.iso8601(read_at)).to eq(Time.current)
      last.reload
      expect(first.reload.read_at).to eq(last.read_at)
      expect(first.read_at).to eq(Time.iso8601(read_at))
      expect(previous.reload.read_at).to eq(1.day.ago)
      expect(newer.reload.read_at).to be_nil
      expect(other.reload.read_at).to be_nil
    end
  end

  it "返事の readAt と、一覧の readAt は、ミリ秒までの同じ文字", openapi: false do
    travel_to(Time.current.change(usec: 123456), with_usec: true) do
      row = notice
      read_notifications(untilId: row.id)
      expect(response).to have_http_status(:ok)
      read_at = response.parsed_body.fetch("readAt")
      expect(read_at).to eq(row.reload.read_at.utc.iso8601(3))
      expect(row.read_at.usec).to eq(123456)
      get "/api/notifications"
      expect(notification_items.sole["readAt"]).to eq(read_at)
    end
  end

  it "既読がある状態で繰り返しても、前の既読日時を変えない", openapi: false do
    row = notice
    Prosopite.pause do
      read_notifications(untilId: row.id)
      expect(response).to have_http_status(:ok)
      first_time = row.reload.read_at
      travel 1.minute do
        read_notifications(untilId: row.id)
        expect(response).to have_http_status(:ok)
        expect(Time.iso8601(response.parsed_body.fetch("readAt"))).to be > first_time
        expect(row.reload.read_at).to eq(first_time)
      end
    end
  end

  it "未読がなくても 200 と現在の日時を返す", openapi: false do
    freeze_time do
      read_notifications(untilId: 1)
      expect(response).to have_http_status(:ok)
      expect(Time.iso8601(response.parsed_body.fetch("readAt"))).to eq(Time.current)
    end
  end

  it "他人の通知の id でも、それ以下の自分の未読だけが変わる", openapi: false do
    own = notice
    other = notice(recipient: @other)
    newer = notice
    read_notifications(untilId: other.id)
    expect(response).to have_http_status(:ok)
    expect(own.reload.read_at).to be_present
    expect(other.reload.read_at).to be_nil
    expect(newer.reload.read_at).to be_nil
  end

  it "他人の recipientId と既読日時を送っても、自分の通知だけを現在の日時で既読にする", openapi: false do
    freeze_time do
      own = notice
      other = notice(recipient: @other)

      read_notifications(untilId: other.id, recipientId: @other.id, readAt: 1.year.ago.iso8601(3))

      expect(response).to have_http_status(:ok)
      expect(own.reload.read_at).to eq(Time.current)
      expect(other.reload.read_at).to be_nil
      expect(response.parsed_body).to eq("readAt" => Time.current.utc.iso8601(3))
    end
  end

  it "存在しない id でも、その手前までの自分の未読だけが変わる", openapi: false do
    row = notice
    missing = row.id + 1
    read_notifications(untilId: missing)
    expect(response).to have_http_status(:ok)
    expect(row.reload.read_at).to be_present
  end

  [ 1, 2**63 - 1 ].each do |value|
    it "整数の境目 #{value} は受け付ける", openapi: false do
      read_notifications(untilId: value)
      expect(response).to have_http_status(:ok)
      expect(response.parsed_body.fetch("readAt")).to be_a(String)
    end
  end

  [ {}, { untilId: nil }, { untilId: "1" }, { untilId: 1.0 }, { untilId: 0 }, { untilId: -1 },
    { untilId: 2**63 }, { untilId: [ 1 ] } ].each_with_index do |input, index|
    it "不正な入力 #{input.inspect} は 400 で何も変えない", openapi: (index.zero? ? {} : false) do
      notice
      before = notification_state
      read_notifications(input)
      expect(response).to have_http_status(:bad_request)
      expect(response.parsed_body["code"]).to eq("BAD_REQUEST")
      expect(notification_state).to eq(before)
    end
  end

  it "ログインなしは、不正な入力より先に 401" do
    cookies.delete("access_token")
    read_notifications(untilId: "invalid")
    expect(response).to have_http_status(:unauthorized)
    expect(response.parsed_body["code"]).to eq("UNAUTHENTICATED")
  end

  it "画面の人が違えば、不正な入力より先に 409" do
    row = notice
    read_notifications({ untilId: "invalid" }, headers: { "X-User-Id" => @other.id.to_s })
    expect(response).to have_http_status(:conflict)
    expect(response.parsed_body["code"]).to eq("USER_CHANGED")
    expect(row.reload.read_at).to be_nil
  end

  it "既読対象を FOR UPDATE SKIP LOCKED で読み、その ID だけを更新する", openapi: false do
    row = notice
    queries = recorded_sql { read_notifications(untilId: row.id) }
    expect(response).to have_http_status(:ok)
    locked = queries.index { |sql| sql.match?(/SELECT.*`notifications`.*FOR UPDATE SKIP LOCKED/i) }
    updated = queries.index { |sql| sql.match?(/UPDATE `notifications`/) }
    expect([ locked, updated ]).to all(be_present)
    expect(locked).to be < updated
    expect(row.reload.read_at).to be_present
  end
end
