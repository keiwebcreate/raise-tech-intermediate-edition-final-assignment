require "rails_helper"

# メンバーの一覧（group.md 4.3・7.1）と、管理者の承認（4.5・7.3）
RSpec.describe "グループの API：メンバー", type: :request do
  let(:user) { create(:user, username: "myself") }
  let(:owner) { create(:user, username: "owner") }
  let(:group) { create(:group, owner: owner) }
  let(:approval) { create(:group, :approval, owner: owner) }

  before { sign_in(user) }

  def items
    response.parsed_body["items"]
  end

  def names
    items.map { |item| item["user"]["username"] }
  end

  def add_member(target, username, joined_at: 1.minute.from_now, **attributes)
    member = create(:user, username: username, **attributes)
    create(:group_membership, group: target, user: member, joined_at: joined_at)
    member
  end

  describe "GET /api/groups/{id}/members" do
    it "管理者が一番上の GroupMember を返す。following・followedBy は見ている自分から見た値" do
      group
      followed = add_member(group, "followed", bio: "本が好き")
      create(:follow, follower: user, following: followed)
      create(:follow, follower: owner, following: user)

      get "/api/groups/#{group.id}/members"

      expect(response).to have_http_status(:ok)
      expect(items.map { |item| item["isOwner"] }).to eq([ true, false ])
      expect(items.first["user"]).to eq(
        "id" => owner.id, "username" => "owner", "displayName" => owner.display_name, "iconUrl" => nil,
        "isMe" => false, "following" => false, "followedBy" => true, "bio" => nil
      )
      expect(items.second["user"].values_at("username", "following", "bio")).to eq([ "followed", true, "本が好き" ])
      expect(items.second["joinedAt"])
        .to eq(GroupMembership.find_by!(user_id: followed.id).joined_at.utc.iso8601(3))
      expect(response.parsed_body["nextCursor"]).to be_nil
      expect(response.body).not_to include(owner.email, followed.email)
    end

    it "承認制は、メンバーなら読める", openapi: false do
      create(:group_membership, group: approval, user: user)

      get "/api/groups/#{approval.id}/members"

      expect(names).to eq(%w[owner myself])
    end

    { "関係ない人" => nil, "承認待ちの人" => [ :pending ], "退会した人" => [] }.each do |label, traits|
      it "承認制では、#{label}は 409 で、名前が1つも入らない" do
        add_member(approval, "secret_member", display_name: "秘密の名前")
        create(:group_membership, *traits, group: approval, user: user) if traits
        GroupMembershipService.leave(group_id: approval.id, user: user) if label == "退会した人"

        get "/api/groups/#{approval.id}/members"

        expect(response).to have_http_status(:conflict)
        expect(response.parsed_body.values_at("code", "message"))
          .to eq([ "GROUP_MEMBERS_ONLY", "このグループの投稿はメンバーだけが見られます" ])
        expect(response.body).not_to include("secret_member", "秘密の名前", "owner")
      end
    end

    it "21人なら続きがある", openapi: false do
      group
      others = Array.new(20) { |n| add_member(group, format("mem%02d", n), joined_at: (n + 1).minutes.from_now) }

      Prosopite.pause do
        get "/api/groups/#{group.id}/members"
        expect(names).to eq([ "owner", *others.first(19).map(&:username) ])

        get "/api/groups/#{group.id}/members", params: { cursor: response.parsed_body["nextCursor"] }
        expect(names).to eq([ others.last.username ])
        expect(response.parsed_body["nextCursor"]).to be_nil
      end
    end

    it "読めない目印は 400、ないグループは 404" do
      get "/api/groups/0/members", params: { cursor: "xxx" }
      expect(response).to have_http_status(:bad_request)

      get "/api/groups/0/members"
      expect(response).to have_http_status(:not_found)
      expect(response.parsed_body["code"]).to eq("GROUP_NOT_FOUND")
    end

    it "ログインしていなければ 401" do
      cookies.delete("access_token")

      get "/api/groups/#{group.id}/members"

      expect(response).to have_http_status(:unauthorized)
    end
  end

  describe "PUT /api/groups/{id}/members/{username}（承認する）" do
    let!(:applicant) do
      create(:user, username: "applicant").tap do |applicant|
        create(:group_membership, :pending, group: approval, user: applicant)
      end
    end

    def approve(username = "applicant")
      put "/api/groups/#{approval.id}/members/#{username}"
    end

    context "管理者のとき" do
      before { sign_in(owner) }

      it "GroupMember を返す" do
        freeze_time do
          approve

          expect(response).to have_http_status(:ok)
          expect(response.parsed_body).to eq(
            "user" => { "id" => applicant.id, "username" => "applicant", "displayName" => applicant.display_name,
                        "iconUrl" => nil, "isMe" => false, "following" => false, "followedBy" => false, "bio" => nil },
            "joinedAt" => Time.current.utc.iso8601(3), "isOwner" => false
          )
        end
      end

      it "もうメンバーなら 200 で、joinedAt は同じ" do
        Prosopite.pause do
          approve
          joined_at = response.parsed_body["joinedAt"]

          travel(1.minute) { approve }

          expect(response).to have_http_status(:ok)
          expect(response.parsed_body["joinedAt"]).to eq(joined_at)
        end
      end

      it "大文字のユーザー名でも同じ人", openapi: false do
        approve("APPLICANT")

        expect(response).to have_http_status(:ok)
      end

      it "承認のあと、返事を作る前にグループが消えても 500 にならない", openapi: false do
        allow(GroupMembershipService).to receive(:approve).and_wrap_original do |original, **args|
          original.call(**args).tap { Group.where(id: approval.id).delete_all }
        end

        approve

        expect(response).to have_http_status(:ok)
        expect(response.parsed_body["isOwner"]).to be(false)
      end

      it "取り下げられた申請と、いない人は 404" do
        GroupMembershipService.leave(group_id: approval.id, user: applicant)

        Prosopite.pause do
          %w[applicant nobody].each do |username|
            approve(username)

            expect(response).to have_http_status(:not_found)
            expect(response.parsed_body.values_at("code", "message"))
              .to eq([ "JOIN_REQUEST_NOT_FOUND", "この申請は取り下げられました" ])
          end
        end
      end
    end

    it "管理者のほかは、メンバーでも 404 で、何も変わらない" do
      create(:group_membership, group: approval, user: user)

      approve

      expect(response).to have_http_status(:not_found)
      expect(response.parsed_body["code"]).to eq("GROUP_NOT_FOUND")
      expect(GroupMembership.find_by!(user_id: applicant.id).status).to eq("pending")
    end

    it "ログインしていなければ 401" do
      cookies.delete("access_token")

      approve

      expect(response).to have_http_status(:unauthorized)
    end
  end
end
