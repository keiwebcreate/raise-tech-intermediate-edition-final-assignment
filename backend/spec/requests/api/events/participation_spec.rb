require "rails_helper"

# 申し込む・取り消す（event.md 7.2）。細かい確かめは EventParticipationService の spec に書き、ここは API の受け渡しを見る
RSpec.describe "イベントの API：申し込み", type: :request do
  let(:user) { create(:user) }
  let(:host) { create(:user) }
  let(:url) { "https://example.com/meeting/secret-room" }
  let(:event) { create(:event, :online, post: create(:post, user: host, post_type: "event"), capacity: 2) }
  let(:path) { "/api/posts/#{event.post_id}/participation" }

  before { sign_in(user) }

  def expect_error(status, code, message)
    expect(response).to have_http_status(status)
    expect(response.parsed_body).to eq("code" => code, "message" => message, "errors" => [])
  end

  def expect_no_url
    expect(response.parsed_body).not_to have_key("onlineUrl")
    expect(response.body).not_to include("secret-room")
  end

  describe "PUT /api/posts/{id}/participation" do
    it "席があれば参加になり、EventDetail と URL を返す" do
      put path

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body).to eq(
        "title" => "読書会", "startsAt" => event.starts_at.iso8601(3), "endsAt" => event.ends_at.iso8601(3),
        "deadlineAt" => event.deadline_at.iso8601(3), "locationType" => "online", "venue" => nil,
        "capacity" => 2, "participantCount" => 1, "waitingCount" => 0, "status" => "open",
        "myRole" => "participating", "myWaitingNumber" => nil, "onlineUrl" => url,
        "participantsPreview" => [ { "id" => user.id, "username" => user.username,
                                     "displayName" => user.display_name, "iconUrl" => nil } ]
      )
    end

    it "満席ならキャンセル待ちになり、URL のキーがない" do
      create_list(:event_participation, 2, event: event)

      put path

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body).to include("myRole" => "waiting", "myWaitingNumber" => 1, "status" => "full",
                                              "participantCount" => 2, "waitingCount" => 1)
      expect_no_url
    end

    it "2回呼んでも同じ", openapi: false do
      Prosopite.pause do
        put path
        first = response.parsed_body
        put path

        expect(response).to have_http_status(:ok)
        expect(response.parsed_body).to eq(first)
      end
      expect(EventParticipation.count).to eq(1)
    end

    it "締め切りのあとは 409" do
      travel_to(event.deadline_at) do
        put path, headers: cookie_header(access_token: AccessToken.issue(user))
      end

      expect_error(:conflict, "EVENT_CLOSED", "申し込みは締め切りました")
    end

    it "中止なら 409" do
      event.update!(canceled_at: Time.current)

      put path

      expect_error(:conflict, "EVENT_CANCELED", "このイベントは中止されました")
    end

    it "開催者は 422" do
      sign_in(host)

      put path

      expect_error(:unprocessable_content, "HOST_CANNOT_APPLY", "開催者は申し込みできません")
    end

    it "ない投稿・ふつうの投稿は 404", openapi: false do
      Prosopite.pause do
        [ 0, create(:post).id ].each do |id|
          put "/api/posts/#{id}/participation"

          expect_error(:not_found, "POST_NOT_FOUND", "この投稿は見つかりません")
        end
      end
    end

    it "見せる相手（Post.visible_to）を通して探す", openapi: false do
      # サービスの前と、返事を作るときの2回
      expect(Post).to receive(:visible_to).with(user).twice.and_call_original

      put path
    end

    it "ログインしていなければ 401" do
      cookies.delete("access_token")

      put path

      expect(response).to have_http_status(:unauthorized)
      expect(EventParticipation.count).to eq(0)
    end
  end

  describe "DELETE /api/posts/{id}/participation" do
    before { create(:event_participation, event: event, user: user) }

    it "取り消すと、立場は null で URL のキーがない" do
      delete path

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body).to include("myRole" => nil, "myWaitingNumber" => nil, "participantCount" => 0,
                                              "participantsPreview" => [])
      expect_no_url
      expect(EventParticipation.count).to eq(0)
    end

    it "参加者が取り消すと、待ちの先頭が繰り上がる", openapi: false do
      create(:event_participation, event: event)
      waiting = create(:event_participation, :waiting, event: event)

      delete path

      expect(response.parsed_body).to include("participantCount" => 2, "waitingCount" => 0)
      expect(waiting.reload.status).to eq("participating")
    end

    it "申し込んでいなくても 200", openapi: false do
      sign_in(create(:user))

      delete path

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body).to include("myRole" => nil, "participantCount" => 1)
    end

    it "開始のあとは 409" do
      travel_to(event.starts_at) do
        delete path, headers: cookie_header(access_token: AccessToken.issue(user))
      end

      expect_error(:conflict, "EVENT_STARTED", "開始したイベントは取り消し・変更できません")
    end

    it "中止なら 409" do
      event.update!(canceled_at: Time.current)

      delete path

      expect_error(:conflict, "EVENT_CANCELED", "このイベントは中止されました")
    end

    it "ない投稿・ふつうの投稿は 404", openapi: false do
      Prosopite.pause do
        [ 0, create(:post).id ].each do |id|
          delete "/api/posts/#{id}/participation"

          expect_error(:not_found, "POST_NOT_FOUND", "この投稿は見つかりません")
        end
      end
    end

    it "ログインしていなければ 401" do
      cookies.delete("access_token")

      delete path

      expect(response).to have_http_status(:unauthorized)
      expect(EventParticipation.count).to eq(1)
    end
  end

  # 返事を作っている間に、開催者が投稿を消すことがある
  describe "申し込み・取り消しの間に投稿が消えたとき", openapi: false do
    def delete_post
      Post.where(id: event.post_id).delete_all
    end

    before { create(:event_participation, event: event) }

    [ [ :put, :apply ], [ :delete, :cancel ] ].each do |method, action|
      it "#{method.upcase}：返事の前に消えたら 404 POST_NOT_FOUND" do
        allow(EventParticipationService).to receive(action).and_wrap_original do |original, **arguments|
          original.call(**arguments).tap { delete_post }
        end

        public_send(method, path)

        expect_error(:not_found, "POST_NOT_FOUND", "この投稿は見つかりません")
      end

      it "#{method.upcase}：返事を作る途中で消えても 500 にしない" do
        allow(EventStats).to receive(:for).and_wrap_original do |original, **arguments|
          delete_post
          original.call(**arguments)
        end

        public_send(method, path)

        expect(response).to have_http_status(:ok)
      end
    end
  end
end

RSpec.describe "申し込みの API：確認したあとに退会", type: :request, openapi: false do
  include GroupPostsHelpers

  it "コントローラーでは見えたが、サービスまでに退会したら 404 で行を作らない" do
    user = create(:user)
    group = create(:group, :approval)
    membership = create(:group_membership, group: group, user: user)
    event = group_event(group: group)
    sign_in(user)
    allow(EventParticipationService).to receive(:apply).and_wrap_original do |original, **arguments|
      membership.destroy!
      original.call(**arguments)
    end

    put "/api/posts/#{event.post_id}/participation"

    expect(response).to have_http_status(:not_found)
    expect(response.parsed_body["code"]).to eq("POST_NOT_FOUND")
    expect(EventParticipation.where(user: user)).to be_empty
  end
end
