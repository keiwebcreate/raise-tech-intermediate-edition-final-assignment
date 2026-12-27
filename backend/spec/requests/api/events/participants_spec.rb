require "rails_helper"

# 参加者の一覧（GET /api/posts/{id}/participants。event.md 4.9・7.2）
RSpec.describe "イベントの API：参加者の一覧", type: :request do
  let(:user) { create(:user, display_name: "見る人") }
  let(:host) { create(:user, display_name: "開催する人") }
  let(:event) { create(:event, post: create(:post, user: host, post_type: "event"), capacity: 3) }
  let(:path) { "/api/posts/#{event.post_id}/participants" }
  let!(:participant) { create(:user, display_name: "参加する人", bio: "よろしく") }
  let!(:waiting) { create(:user, display_name: "待っている人") }

  before do
    create(:event_participation, event: event, user: participant)
    create(:event_participation, :waiting, event: event, user: waiting)
    create(:follow, follower: user, following: participant)
    sign_in(user)
  end

  def item(person, **overrides)
    { "id" => person.id, "username" => person.username, "displayName" => person.display_name, "iconUrl" => nil,
      "bio" => person.bio, "isMe" => false, "following" => false, "followedBy" => false }.merge(overrides.stringify_keys)
  end

  describe "GET /api/posts/{id}/participants" do
    it "開催者でない人には、キャンセル待ちは人数だけ（waiting のキーも、名前もない）" do
      get path

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body).to eq(
        "host" => item(host), "participants" => [ item(participant, following: true) ], "waitingCount" => 1
      )
      expect(response.body).not_to include("待っている人", waiting.username, participant.email, host.email)
    end

    it "開催者には、キャンセル待ちの人も順番どおりに返す" do
      sign_in(host)

      get path

      expect(response.parsed_body["waiting"]).to eq([ { "number" => 1, "user" => item(waiting) } ])
      expect(response.parsed_body["host"]).to include("isMe" => true)
      expect(response.body).not_to include(waiting.email)
    end

    it "人数が増えても SQL の回数は同じ", openapi: false do
      sign_in(host)
      count = lambda do
        queries = 0
        counter = ->(*, payload) { queries += 1 unless payload[:name] == "SCHEMA" || payload[:cached] }
        ActiveSupport::Notifications.subscribed(counter, "sql.active_record") { get path }
        queries
      end
      Prosopite.pause do
        before = count.call
        3.times do
          create(:event_participation, event: event)
          create(:event_participation, :waiting, event: event)
        end

        expect(count.call).to eq(before)
      end
    end

    it "ふつうの投稿・ない投稿は 404" do
      Prosopite.pause do
        [ 0, create(:post).id ].each do |id|
          get "/api/posts/#{id}/participants"

          expect(response).to have_http_status(:not_found)
          expect(response.parsed_body["code"]).to eq("POST_NOT_FOUND")
        end
      end
    end

    it "ログインしていなければ 401" do
      cookies.delete("access_token")

      get path

      expect(response).to have_http_status(:unauthorized)
    end
  end
end
