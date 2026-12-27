require "rails_helper"

# グループのページ（GR-03。group.md 4.3・7.1）
RSpec.describe "グループの API：1件", type: :request do
  let(:user) { create(:user) }
  let(:owner) { create(:user, username: "owner") }
  let(:group) { create(:group, :approval, owner: owner, name: "読書会", description: "本の話") }

  before { sign_in(user) }

  describe "GET /api/groups/{id}" do
    it "承認制でも、メンバーでない人に全部の項目を返す。承認待ちは memberCount に入らない" do
      create(:group_membership, :pending, group: group)

      get "/api/groups/#{group.id}"

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body).to eq(
        "id" => group.id, "name" => "読書会", "description" => "本の話", "joinPolicy" => "approval", "memberCount" => 1,
        "owner" => { "id" => owner.id, "username" => "owner", "displayName" => owner.display_name, "iconUrl" => nil },
        "myStatus" => nil, "createdAt" => group.reload.created_at.utc.iso8601(3)
      )
      expect(response.body).not_to include(owner.email)
    end

    { "member" => [], "pending" => [ :pending ] }.each do |status, traits|
      it "myStatus は #{status}" do
        create(:group_membership, *traits, group: group, user: user)

        get "/api/groups/#{group.id}"

        expect(response.parsed_body["myStatus"]).to eq(status)
      end
    end

    it "説明がなければ null" do
      get "/api/groups/#{create(:group, owner: owner).id}"

      expect(response.parsed_body["description"]).to be_nil
    end

    it "管理者の myStatus は owner", openapi: false do
      sign_in(owner)

      get "/api/groups/#{group.id}"

      expect(response.parsed_body["myStatus"]).to eq("owner")
    end

    it "ないグループは 404" do
      get "/api/groups/#{group.id + 1}"

      expect(response).to have_http_status(:not_found)
      expect(response.parsed_body.values_at("code", "message")).to eq([ "GROUP_NOT_FOUND", "このグループは見つかりません" ])
    end

    it "ログインしていなければ 401" do
      cookies.delete("access_token")

      get "/api/groups/#{group.id}"

      expect(response).to have_http_status(:unauthorized)
    end
  end
end
