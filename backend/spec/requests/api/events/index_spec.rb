require "rails_helper"

# 自分のイベント（GET /api/events。event.md 4.10・7.2）。どれが出るかの細かい確かめは MyEvents の spec
RSpec.describe "イベントの API：自分のイベント", type: :request do
  let(:user) { create(:user) }
  let(:host) { create(:user) }

  before { sign_in(user) }

  def event_at(hours, host: self.host, participants: 0, **attributes)
    starts_at = hours.hours.from_now.change(min: 0, sec: 0, usec: 0)
    event = create(:event, :online, post: create(:post, user: host, post_type: "event"), capacity: 5,
                                    starts_at: starts_at, ends_at: starts_at + 1.hour, deadline_at: starts_at,
                                    **attributes)
    create_list(:event_participation, participants, event: event)
    event
  end

  def join(event)
    create(:event_participation, event: event, user: user)
    event
  end

  def items
    response.parsed_body["items"]
  end

  describe "GET /api/events" do
    let!(:upcoming) do
      Prosopite.pause { [ join(event_at(24, participants: 1)), join(event_at(48, participants: 2)), join(event_at(72)) ] }
    end

    it "tab がなければ参加予定。Post の形で返し、参加者でも onlineUrl は返さない" do
      get "/api/events"

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body["nextCursor"]).to be_nil
      expect(items.map { |item| item["id"] }).to eq(upcoming.map(&:post_id))
      expect(items.map { |item| item["event"].values_at("participantCount", "myRole") })
        .to eq([ [ 2, "participating" ], [ 3, "participating" ], [ 1, "participating" ] ])
      expect(response.body).not_to include("onlineUrl", "secret-room")
    end

    it "tab=hosting は開いたイベント。開催者でも onlineUrl は返さない" do
      hosted = event_at(24, host: user)

      get "/api/events", params: { tab: "hosting" }

      expect(items.map { |item| item["id"] }).to eq([ hosted.post_id ])
      expect(response.body).not_to include("onlineUrl", "secret-room")
    end

    it "tab=past は終わったイベント" do
      ended = join(event_at(-24))

      get "/api/events", params: { tab: "past" }

      expect(items.map { |item| item["id"] }).to eq([ ended.post_id ])
      expect(response.body).not_to include("onlineUrl", "secret-room")
    end

    it "知らない tab・読めない目印は 400" do
      # 1つの例で同じ API を何回も呼ぶので、N+1 の見張り（Prosopite）は止める
      Prosopite.pause do
        [ { tab: "all" }, { tab: "" }, { tab: [ "past" ] }, { cursor: "x" } ].each do |params|
          get "/api/events", params: params

          expect(response).to have_http_status(:bad_request), params.inspect
          expect(response.parsed_body["code"]).to eq("BAD_REQUEST")
        end
      end
    end

    it "ログインしていなければ 401" do
      cookies.delete("access_token")

      get "/api/events"

      expect(response).to have_http_status(:unauthorized)
    end
  end
end
