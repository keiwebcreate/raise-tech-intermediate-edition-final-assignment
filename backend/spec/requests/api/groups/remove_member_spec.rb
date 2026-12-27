require "rails_helper"

# メンバーを外す（GR-08。group.md 4.8・7.3）。管理者だけ
RSpec.describe "グループの API：メンバーを外す", type: :request do
  include GroupPostsHelpers

  let(:owner) { create(:user, username: "owner") }
  let(:user) { create(:user, username: "taro") }
  let(:group) { create(:group, :approval, owner: owner) }
  let!(:membership) { create(:group_membership, group: group, user: user) }

  before { sign_in(owner) }

  def remove(username = "taro", target: group, headers: {})
    delete "/api/groups/#{target.id}/members/#{username}", headers: headers
  end

  def expect_error(status, code, message)
    expect(response).to have_http_status(status)
    expect(response.parsed_body.values_at("code", "message")).to eq([ code, message ])
  end

  describe "DELETE /api/groups/{id}/members/{username}" do
    it "204 で、行が消える" do
      remove

      expect(response).to have_http_status(:no_content)
      expect(response.body).to be_empty
      expect(GroupMembership.exists?(membership.id)).to be(false)
    end

    it "大文字のユーザー名でも同じ人", openapi: false do
      remove("TARO")

      expect(response).to have_http_status(:no_content)
      expect(GroupMembership.exists?(membership.id)).to be(false)
    end

    it "管理者自身は 422 CANNOT_REMOVE_OWNER" do
      remove("owner")

      expect_error(:unprocessable_content, "CANNOT_REMOVE_OWNER", "管理者は外せません")
      expect(response.parsed_body["errors"]).to eq([])
      expect(GroupMembership.where(group_id: group.id, user_id: owner.id)).to be_present
    end

    it "その名前の人がいなければ 404 USER_NOT_FOUND" do
      remove("nobody")

      expect_error(:not_found, "USER_NOT_FOUND", "このアカウントは存在しません")
    end

    %w[stranger pending].each do |role|
      it "#{role} は 404 USER_NOT_FOUND で、承認待ちの行は消えない", openapi: false do
        other = create(:user, username: "other")
        create(:group_membership, :pending, group: group, user: other) if role == "pending"
        before = GroupMembership.where(group_id: group.id).count

        remove("other")

        expect_error(:not_found, "USER_NOT_FOUND", "このアカウントは存在しません")
        expect(GroupMembership.where(group_id: group.id).count).to eq(before)
      end
    end

    %w[member pending stranger other_owner].each do |role|
      it "#{role} には、ないグループと同じ 404 で、何も変わらない", openapi: (role == "member" ? {} : false) do
        actor = role == "other_owner" ? create(:group).owner : create(:user)
        create(:group_membership, group: group, user: actor) if %w[member other_owner].include?(role)
        create(:group_membership, :pending, group: group, user: actor) if role == "pending"
        sign_in(actor)

        remove

        expect_error(:not_found, "GROUP_NOT_FOUND", "このグループは見つかりません")
        expect(GroupMembership.exists?(membership.id)).to be(true)
      end
    end

    it "ないグループは 404 GROUP_NOT_FOUND", openapi: false do
      delete "/api/groups/0/members/taro"

      expect_error(:not_found, "GROUP_NOT_FOUND", "このグループは見つかりません")
    end

    it "ログインしていなければ 401 で、何も変わらない" do
      cookies.delete("access_token")

      remove

      expect(response).to have_http_status(:unauthorized)
      expect(GroupMembership.exists?(membership.id)).to be(true)
    end

    it "画面の人が違えば 409 で、何も変わらない", openapi: false do
      remove(headers: { "X-User-Id" => (owner.id + 1).to_s })

      expect(response).to have_http_status(:conflict)
      expect(response.parsed_body["code"]).to eq("USER_CHANGED")
      expect(GroupMembership.exists?(membership.id)).to be(true)
    end

    it "承認制で外された人は、中身を見られない。自分の投稿は見られ、もう一度申請できる", openapi: false do
      others = create(:post, group: group, user: owner)
      mine = create(:post, group: group, user: user)

      remove
      expect(response).to have_http_status(:no_content)

      sign_in(user)
      Prosopite.pause do
        get "/api/posts/#{others.id}"
        expect_error(:not_found, "POST_NOT_FOUND", "この投稿は見つかりません")
        get "/api/groups/#{group.id}/posts"
        expect_error(:conflict, "GROUP_MEMBERS_ONLY", "このグループの投稿はメンバーだけが見られます")
        get "/api/groups/#{group.id}/members"
        expect_error(:conflict, "GROUP_MEMBERS_ONLY", "このグループの投稿はメンバーだけが見られます")
        get "/api/posts/#{mine.id}"
        expect(response).to have_http_status(:ok)
        put "/api/groups/#{group.id}/membership"
        expect(response).to have_http_status(:ok)
        expect(response.parsed_body["myStatus"]).to eq("pending")
      end
    end

    it "承認制では、中のイベントの申し込みを取り消して繰り上げる", openapi: false do
      event = group_event(group: group, capacity: 2)
      create(:event_participation, event: event, user: user)
      create(:event_participation, event: event)
      waiting = create(:event_participation, :waiting, event: event)

      remove

      expect(response).to have_http_status(:no_content)
      expect(EventParticipation.where(event: event, user: user)).to be_empty
      expect(waiting.reload.status).to eq("participating")
    end

    it "イベントが3件あっても、外すと申し込みが全部消え、各イベントで待っている人が繰り上がる", openapi: false do
      seated, waiting = create_list(:user, 2)
      [ seated, waiting ].each { |person| create(:group_membership, group: group, user: person) }
      events = 3.times.map do
        group_event(group: group, capacity: 2).tap do |event|
          create(:event_participation, event: event, user: user)
          create(:event_participation, event: event, user: seated)
          create(:event_participation, :waiting, event: event, user: waiting)
        end
      end

      # 計画どおり、イベントを1件ずつ繰り上げる（退会の spec と同じ）
      Prosopite.pause { remove }

      expect(response).to have_http_status(:no_content)
      rows = EventParticipation.where(event_id: events.map(&:id)).pluck(:event_id, :user_id, :status)
      expected = events.flat_map { |event| [ [ event.id, seated.id, "participating" ], [ event.id, waiting.id, "participating" ] ] }
      expect(rows).to match_array(expected)
    end

    it "外された人は、終了・中止のイベントに申し込みが残っていても、イベントの一覧・参加者・コメントが見られない", openapi: false do
      ended = group_event(group: group, title: "秘密の終了イベント", starts_at: 2.days.ago, ends_at: 1.day.ago)
      canceled = group_event(group: group, title: "秘密の中止イベント", canceled_at: Time.current)
      [ ended, canceled ].each { |event| create(:event_participation, event: event, user: user) }

      remove

      expect(response).to have_http_status(:no_content)
      expect(EventParticipation.where(user: user).count).to eq(2)
      sign_in(user)
      Prosopite.pause do
        get "/api/events", params: { tab: "past" }
        expect(response).to have_http_status(:ok)
        expect(response.parsed_body["items"]).to eq([])
        [ ended, canceled ].each do |event|
          %w[participants comments].each do |path|
            get "/api/posts/#{event.post_id}/#{path}"
            expect_error(:not_found, "POST_NOT_FOUND", "この投稿は見つかりません")
          end
        end
      end
    end

    it "誰でも入れるグループでは、申し込みは残る", openapi: false do
      group.update!(join_policy: "open")
      participation = create(:event_participation, event: group_event(group: group), user: user)

      remove

      expect(response).to have_http_status(:no_content)
      expect(participation.reload.status).to eq("participating")
    end
  end
end
