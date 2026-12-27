require "rails_helper"

# イベントを中止する（event.md 4.7・7.2）。細かい確かめは EventParticipationService の spec に書き、ここは API の受け渡しを見る
RSpec.describe "イベントの API：中止", type: :request do
  let(:host) { create(:user) }
  let(:url) { "https://example.com/meeting/secret-room" }
  let(:event) { create(:event, :online, post: create(:post, user: host, post_type: "event")) }
  let(:path) { "/api/posts/#{event.post_id}/event_cancellation" }

  before { sign_in(host) }

  def expect_error(status, code, message)
    expect(response).to have_http_status(status)
    expect(response.parsed_body).to eq("code" => code, "message" => message, "errors" => [])
  end

  describe "POST /api/posts/{id}/event_cancellation" do
    it "中止にして EventDetail を返す。開催者なので onlineUrl がある" do
      post path

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body).to include("status" => "canceled", "myRole" => "host", "onlineUrl" => url,
                                              "participantsPreview" => [])
    end

    it "2回呼んでも同じ", openapi: false do
      Prosopite.pause do
        post path
        first = response.parsed_body
        post path

        expect(response).to have_http_status(:ok)
        expect(response.parsed_body).to eq(first)
      end
    end

    it "終了のあとは 409" do
      travel_to(event.ends_at) do
        post path, headers: cookie_header(access_token: AccessToken.issue(host))
      end

      expect_error(:conflict, "EVENT_ENDED", "終了したイベントは中止できません")
    end

    it "他人・ふつうの投稿・ない投稿は 404" do
      other = create(:user)

      Prosopite.pause do
        sign_in(other)
        post path
        expect_error(:not_found, "POST_NOT_FOUND", "この投稿は見つかりません")

        sign_in(host)
        [ 0, create(:post, user: host).id ].each do |id|
          post "/api/posts/#{id}/event_cancellation"
          expect_error(:not_found, "POST_NOT_FOUND", "この投稿は見つかりません")
        end
      end
      expect(event.reload.canceled_at).to be_nil
    end

    it "ログインしていなければ 401" do
      cookies.delete("access_token")

      post path

      expect(response).to have_http_status(:unauthorized)
      expect(event.reload.canceled_at).to be_nil
    end
  end
end
