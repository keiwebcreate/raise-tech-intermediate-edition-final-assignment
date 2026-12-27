require "rails_helper"

# 承認待ちの一覧と、お断り（group.md 4.5・7.3）。管理者だけ
RSpec.describe "グループの API：承認待ち", type: :request do
  let(:owner) { create(:user, username: "owner") }
  let(:group) { create(:group, :approval, owner: owner) }

  before { sign_in(owner) }

  def items
    response.parsed_body["items"]
  end

  def names
    items.map { |item| item["user"]["username"] }
  end

  def applicant(username, target: group, **attributes)
    create(:user, username: username, **attributes).tap do |user|
      create(:group_membership, :pending, group: target, user: user)
    end
  end

  describe "GET /api/groups/{id}/requests" do
    it "申請した順の GroupJoinRequest を返す。ほかのグループの申請は出ない" do
      first = applicant("first", bio: "よろしく")
      applicant("second")
      applicant("other", target: create(:group, :approval, owner: owner))

      get "/api/groups/#{group.id}/requests"

      expect(response).to have_http_status(:ok)
      expect(names).to eq(%w[first second])
      expect(items.first).to eq(
        "user" => { "id" => first.id, "username" => "first", "displayName" => first.display_name, "iconUrl" => nil,
                    "isMe" => false, "following" => false, "followedBy" => false, "bio" => "よろしく" },
        "requestedAt" => GroupMembership.find_by!(user_id: first.id).created_at.utc.iso8601(3)
      )
      expect(response.parsed_body["nextCursor"]).to be_nil
      expect(response.body).not_to include(first.email)
    end

    it "21件なら続きがある", openapi: false do
      others = Array.new(21) { |n| applicant(format("app%02d", n)) }

      Prosopite.pause do
        get "/api/groups/#{group.id}/requests"
        expect(names).to eq(others.first(20).map(&:username))

        get "/api/groups/#{group.id}/requests", params: { cursor: response.parsed_body["nextCursor"] }
        expect(names).to eq([ others.last.username ])
        expect(response.parsed_body["nextCursor"]).to be_nil
      end
    end

    it "誰でも入れるグループは空", openapi: false do
      open_group = create(:group, owner: owner)

      get "/api/groups/#{open_group.id}/requests"

      expect(items).to eq([])
    end

    it "管理者のほかは、メンバーでも 404" do
      applicant("hidden")
      member = create(:group_membership, group: group).user
      sign_in(member)

      get "/api/groups/#{group.id}/requests"

      expect(response).to have_http_status(:not_found)
      expect(response.parsed_body["code"]).to eq("GROUP_NOT_FOUND")
      expect(response.body).not_to include("hidden")
    end

    it "読めない目印は 400" do
      sign_in(create(:user))

      get "/api/groups/#{group.id}/requests", params: { cursor: "xxx" }

      expect(response).to have_http_status(:bad_request)
    end

    it "ログインしていなければ 401" do
      cookies.delete("access_token")

      get "/api/groups/#{group.id}/requests"

      expect(response).to have_http_status(:unauthorized)
    end
  end

  describe "DELETE /api/groups/{id}/requests/{username}（お断りする）" do
    let!(:target) { applicant("target") }

    def reject(username = "target")
      delete "/api/groups/#{group.id}/requests/#{username}"
    end

    it "204 で申請が消え、もう一度申請できる" do
      reject

      expect(response).to have_http_status(:no_content)
      expect(GroupMembership.where(user_id: target.id)).to be_empty
      expect(GroupMembershipService.join(group_id: group.id, user: target)).to eq("pending")
    end

    it "メンバーを指しても外れず 404" do
      member = create(:group_membership, group: group, user: create(:user, username: "member")).user

      reject("member")

      expect(response).to have_http_status(:not_found)
      expect(response.parsed_body["code"]).to eq("JOIN_REQUEST_NOT_FOUND")
      expect(GroupMembership.where(user_id: member.id).count).to eq(1)
    end

    it "管理者のほかは 404 で、何も変わらない" do
      sign_in(create(:user))

      reject

      expect(response).to have_http_status(:not_found)
      expect(response.parsed_body["code"]).to eq("GROUP_NOT_FOUND")
      expect(GroupMembership.where(user_id: target.id).count).to eq(1)
    end

    it "ログインしていなければ 401" do
      cookies.delete("access_token")

      reject

      expect(response).to have_http_status(:unauthorized)
      expect(GroupMembership.where(user_id: target.id).count).to eq(1)
    end
  end
end
