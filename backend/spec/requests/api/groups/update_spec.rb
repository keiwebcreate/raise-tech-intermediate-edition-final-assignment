require "rails_helper"

# グループの名前・説明・参加方法を変える（GR-08。group.md 4.8・7.3）。管理者だけ
RSpec.describe "グループの API：変更", type: :request do
  include GroupPostsHelpers

  let(:owner) { create(:user, username: "owner") }
  let(:group) { create(:group, owner: owner, name: "読書会", description: "本の話") }
  let(:approval) { create(:group, :approval, owner: owner, name: "読書会", description: "本の話") }

  before { sign_in(owner) }

  def update_group(target = group, headers: {}, **body)
    patch "/api/groups/#{target.id}", params: body, as: :json, headers: headers
  end

  def errors
    response.parsed_body["errors"]
  end

  def stored(target = group)
    Group.find(target.id).attributes
  end

  def statuses(target)
    GroupMembership.where(group_id: target.id).order(:id).pluck(:user_id, :status)
  end

  def expect_field_error(field, message)
    expect(response).to have_http_status(:unprocessable_content)
    expect(response.parsed_body["code"]).to eq("VALIDATION_ERROR")
    expect(errors).to eq([ { "field" => field, "message" => message } ])
  end

  describe "PATCH /api/groups/{id}" do
    it "名前・説明・参加方法を変えて、200 で Group を返す" do
      update_group(name: "新しい会", description: "新しい説明", joinPolicy: "approval")

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body).to eq(
        "id" => group.id, "name" => "新しい会", "description" => "新しい説明", "joinPolicy" => "approval",
        "memberCount" => 1,
        "owner" => { "id" => owner.id, "username" => "owner", "displayName" => owner.display_name, "iconUrl" => nil },
        "myStatus" => "owner", "createdAt" => group.reload.created_at.utc.iso8601(3), "applicationsToCancel" => 0
      )
      expect(response.body).not_to include(owner.email)
    end

    it "承認制 → 誰でも入れる：返事の memberCount は、承認待ちをメンバーにしたあとの数", openapi: false do
      pending_users = create_list(:user, 2)
      pending_users.each { |user| create(:group_membership, :pending, group: approval, user: user) }

      update_group(approval, joinPolicy: "open")

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body).to include("joinPolicy" => "open", "memberCount" => 3, "myStatus" => "owner",
                                              "applicationsToCancel" => 0)
      expect(statuses(approval).map(&:last)).to eq(%w[member member member])
    end

    it "何も送らなければ、何も変えずに 200", openapi: false do
      group
      before = stored

      travel 1.day do
        sign_in(owner)
        update_group
      end

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body).to include("name" => "読書会", "description" => "本の話", "joinPolicy" => "open")
      expect(stored).to eq(before)
    end

    { name: "名前だけ", description: "説明だけ", joinPolicy: "参加方法だけ" }.each do |key, label|
      it "#{label}を送ると、ほかの項目は変わらない", openapi: false do
        value = { name: "新しい会", description: "新しい説明", joinPolicy: "approval" }.fetch(key)

        update_group(key => value)

        expect(response).to have_http_status(:ok)
        expected = { "name" => "読書会", "description" => "本の話", "joinPolicy" => "open" }.merge(key.to_s => value)
        expect(response.parsed_body).to include(expected)
      end
    end

    [ nil, "", "  　 " ].each do |value|
      it "説明の #{value.inspect} は説明を消す", openapi: false do
        update_group(description: value)

        expect(response).to have_http_status(:ok)
        expect(response.parsed_body["description"]).to be_nil
        expect(group.reload.description).to be_nil
      end
    end

    it "名前50文字・説明500文字はできる", openapi: false do
      update_group(name: "あ" * 50, description: "い" * 500)

      expect(response).to have_http_status(:ok)
      expect(group.reload).to have_attributes(name: "あ" * 50, description: "い" * 500)
    end

    [ nil, 123, true, [ "a" ], { "a" => "b" }, "", "　 ", "\u200B" ].each do |value|
      it "名前の #{value.inspect} は 422「グループ名を入力してください」", openapi: false do
        group
        before = stored

        update_group(name: value)

        expect_field_error("name", "グループ名を入力してください")
        expect(stored).to eq(before)
      end
    end

    it "名前が51文字なら 422" do
      update_group(name: "あ" * 51)

      expect_field_error("name", "グループ名は50文字以内で入力してください")
    end

    it "名前に改行があれば 422", openapi: false do
      update_group(name: "読書\n会")

      expect_field_error("name", "グループ名に使えない文字が含まれています")
    end

    [ "あ" * 501, 123, true, [ "a" ], { "a" => "b" } ].each do |value|
      it "説明の #{value.inspect.truncate(20)} は 422", openapi: false do
        group
        before = stored

        update_group(description: value)

        expect_field_error("description", "説明は500文字以内で入力してください")
        expect(stored).to eq(before)
      end
    end

    [ nil, "secret", "", 1, true, [ "open" ], { "a" => "open" } ].each do |value|
      it "参加方法の #{value.inspect} は 422「参加方法を選んでください」", openapi: false do
        group
        before = stored

        update_group(joinPolicy: value)

        expect_field_error("joinPolicy", "参加方法を選んでください")
        expect(stored).to eq(before)
      end
    end

    it "いくつもの誤りは、1回でまとめて返し、何も変えない", openapi: false do
      create(:group_membership, :pending, group: approval)
      before = [ stored(approval), statuses(approval) ]

      update_group(approval, name: "", description: "あ" * 501, joinPolicy: "secret")

      expect(response).to have_http_status(:unprocessable_content)
      expect(errors).to contain_exactly(
        { "field" => "name", "message" => "グループ名を入力してください" },
        { "field" => "description", "message" => "説明は500文字以内で入力してください" },
        { "field" => "joinPolicy", "message" => "参加方法を選んでください" }
      )
      expect([ stored(approval), statuses(approval) ]).to eq(before)
    end

    it "誤りが1つでもあれば、承認待ちの人も参加方法も変わらない", openapi: false do
      create(:group_membership, :pending, group: approval)
      before = [ stored(approval), statuses(approval) ]

      update_group(approval, name: "", joinPolicy: "open")

      expect_field_error("name", "グループ名を入力してください")
      expect([ stored(approval), statuses(approval) ]).to eq(before)
    end

    it "管理者・番号などの、ほかの項目は使わない", openapi: false do
      other = create(:user)
      group
      before = stored

      update_group(ownerId: other.id, owner_id: other.id, memberCount: 100, id: 0, nameNormalized: "x",
                   createdAt: "2000-01-01T00:00:00Z")

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body).to include("id" => group.id, "memberCount" => 1)
      expect(stored).to eq(before)
    end

    it "承認制にすると、メンバーでない人の申し込みが消え、中身が見えなくなる", openapi: false do
      member = create(:group_membership, group: group).user
      stranger = create(:user)
      event = group_event(group: group, capacity: 2)
      create(:event_participation, event: event, user: stranger)
      create(:event_participation, event: event)
      create(:event_participation, :waiting, event: event, user: member)
      created = create(:post, group: group, user: member)

      update_group(joinPolicy: "approval")

      expect(response).to have_http_status(:ok)
      expect(EventParticipation.where(event: event, user: stranger)).to be_empty
      expect(EventParticipation.where(event: event, user: member).pluck(:status)).to eq([ "participating" ])
      sign_in(stranger)
      Prosopite.pause do
        get "/api/posts/#{created.id}"
        expect(response).to have_http_status(:not_found)
        expect(response.parsed_body["code"]).to eq("POST_NOT_FOUND")
        get "/api/groups/#{group.id}/posts"
        expect(response).to have_http_status(:conflict)
        expect(response.parsed_body["code"]).to eq("GROUP_MEMBERS_ONLY")
      end
    end

    it "イベントが3件あっても、承認制にすると、メンバーでない人が全部消え、各イベントでメンバーが繰り上がる", openapi: false do
      seated, waiting = create_list(:user, 2)
      [ seated, waiting ].each { |user| create(:group_membership, group: group, user: user) }
      stranger, early = create_list(:user, 2)
      events = 3.times.map do
        group_event(group: group, capacity: 2).tap do |event|
          create(:event_participation, event: event, user: stranger)
          create(:event_participation, event: event, user: seated)
          # メンバーでない人が先に待っている。先に繰り上げると、この人が参加になってしまう
          create(:event_participation, :waiting, event: event, user: early, created_at: 2.minutes.ago)
          create(:event_participation, :waiting, event: event, user: waiting, created_at: 1.minute.ago)
        end
      end

      # 計画どおり、イベントを1件ずつ繰り上げる（本数はサービスの spec で見張る）
      Prosopite.pause { update_group(joinPolicy: "approval") }

      expect(response).to have_http_status(:ok)
      rows = EventParticipation.where(event_id: events.map(&:id)).pluck(:event_id, :user_id, :status)
      expected = events.flat_map { |event| [ [ event.id, seated.id, "participating" ], [ event.id, waiting.id, "participating" ] ] }
      expect(rows).to match_array(expected)
    end

    it "承認制にしたあと、終了・中止のイベントに申し込みが残っていても、メンバーでない人には中身が見えない", openapi: false do
      stranger = create(:user)
      ended = group_event(group: group, title: "秘密の終了イベント", starts_at: 2.days.ago, ends_at: 1.day.ago)
      canceled = group_event(group: group, title: "秘密の中止イベント", canceled_at: Time.current)
      [ ended, canceled ].each { |event| create(:event_participation, event: event, user: stranger) }

      update_group(joinPolicy: "approval")

      expect(response).to have_http_status(:ok)
      expect(EventParticipation.where(user: stranger).count).to eq(2)
      sign_in(stranger)
      Prosopite.pause do
        get "/api/events", params: { tab: "past" }
        expect(response).to have_http_status(:ok)
        expect(response.parsed_body["items"]).to eq([])
        [ ended, canceled ].each do |event|
          get "/api/posts/#{event.post_id}/participants"
          expect(response).to have_http_status(:not_found)
          expect(response.parsed_body["code"]).to eq("POST_NOT_FOUND")
        end
      end
    end

    it "誰でも入れるにすると、これまでの投稿をログインしている全員が見られる", openapi: false do
      created = create(:post, group: approval, user: owner)

      update_group(approval, joinPolicy: "open")

      expect(response).to have_http_status(:ok)
      sign_in(create(:user))
      get "/api/posts/#{created.id}"
      expect(response).to have_http_status(:ok)
    end
  end

  describe "管理者でない人" do
    %w[member pending stranger other_owner].each do |role|
      it "#{role} は 404 GROUP_NOT_FOUND で、何も変わらない（入力の誤りより先）", openapi: (role == "member" ? {} : false) do
        create(:group_membership, :pending, group: approval)
        actor = role == "other_owner" ? create(:group).owner : create(:user)
        create(:group_membership, group: approval, user: actor) if %w[member other_owner].include?(role)
        create(:group_membership, :pending, group: approval, user: actor) if role == "pending"
        before = [ stored(approval), statuses(approval) ]
        sign_in(actor)

        update_group(approval, name: "", joinPolicy: "open")

        expect(response).to have_http_status(:not_found)
        expect(response.parsed_body.values_at("code", "message")).to eq([ "GROUP_NOT_FOUND", "このグループは見つかりません" ])
        expect([ stored(approval), statuses(approval) ]).to eq(before)
      end
    end

    it "ないグループは 404 GROUP_NOT_FOUND", openapi: false do
      patch "/api/groups/0", params: { name: "x" }, as: :json

      expect(response).to have_http_status(:not_found)
      expect(response.parsed_body["code"]).to eq("GROUP_NOT_FOUND")
    end
  end

  it "ログインしていなければ 401 で、何も変わらない" do
    group
    before = stored
    cookies.delete("access_token")

    update_group(name: "新しい会")

    expect(response).to have_http_status(:unauthorized)
    expect(stored).to eq(before)
  end

  it "画面の人が違えば 409（グループの確認より先）", openapi: false do
    patch "/api/groups/0", params: { name: "x" }, as: :json, headers: { "X-User-Id" => (owner.id + 1).to_s }

    expect(response).to have_http_status(:conflict)
    expect(response.parsed_body["code"]).to eq("USER_CHANGED")
  end
end
