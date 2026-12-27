require "rails_helper"

# 参加する・申請する・退会する・取り下げる（GR-04〜GR-06。group.md 4.4〜4.6・7.2）
RSpec.describe "グループの API：参加と退会", type: :request do
  let(:user) { create(:user) }
  let(:owner) { create(:user) }
  let(:group) { create(:group, owner: owner) }
  let(:approval) { create(:group, :approval, owner: owner) }

  before { sign_in(user) }

  def body
    response.parsed_body.values_at("id", "myStatus", "memberCount")
  end

  describe "PUT /api/groups/{id}/membership" do
    it "誰でも入れるグループは、すぐ member。返事の数は参加のあと" do
      put "/api/groups/#{group.id}/membership"

      expect(response).to have_http_status(:ok)
      expect(body).to eq([ group.id, "member", 2 ])
    end

    it "承認制は pending で、数に入らない" do
      put "/api/groups/#{approval.id}/membership"

      expect(body).to eq([ approval.id, "pending", 1 ])
    end

    it "2回呼んでも同じ" do
      Prosopite.pause do
        2.times { put "/api/groups/#{group.id}/membership" }
      end

      expect(response).to have_http_status(:ok)
      expect(body).to eq([ group.id, "member", 2 ])
    end

    it "管理者が呼んでも owner のまま", openapi: false do
      sign_in(owner)

      put "/api/groups/#{group.id}/membership"

      expect(body).to eq([ group.id, "owner", 1 ])
    end

    it "ないグループは 404" do
      put "/api/groups/0/membership"

      expect(response).to have_http_status(:not_found)
      expect(response.parsed_body["code"]).to eq("GROUP_NOT_FOUND")
    end

    it "ログインしていなければ 401" do
      cookies.delete("access_token")

      put "/api/groups/#{group.id}/membership"

      expect(response).to have_http_status(:unauthorized)
      expect(GroupMembership.where(group_id: group.id).count).to eq(1)
    end
  end

  describe "DELETE /api/groups/{id}/membership" do
    it "退会すると myStatus は null で、数が減る" do
      create(:group_membership, group: group, user: user)

      delete "/api/groups/#{group.id}/membership"

      expect(response).to have_http_status(:ok)
      expect(body).to eq([ group.id, nil, 1 ])
    end

    it "承認待ちなら、取り下げになる", openapi: false do
      create(:group_membership, :pending, group: approval, user: user)

      delete "/api/groups/#{approval.id}/membership"

      expect(body).to eq([ approval.id, nil, 1 ])
      expect(GroupMembership.where(user_id: user.id)).to be_empty
    end

    it "関係ない人が呼んでも 200", openapi: false do
      delete "/api/groups/#{group.id}/membership"

      expect(response).to have_http_status(:ok)
      expect(body).to eq([ group.id, nil, 1 ])
    end

    it "管理者は 422" do
      sign_in(owner)

      delete "/api/groups/#{group.id}/membership"

      expect(response).to have_http_status(:unprocessable_content)
      expect(response.parsed_body.values_at("code", "message")).to eq([ "OWNER_CANNOT_LEAVE", "管理者は退会できません" ])
      expect(GroupMembership.where(group_id: group.id).count).to eq(1)
    end

    it "ないグループは 404" do
      delete "/api/groups/0/membership"

      expect(response).to have_http_status(:not_found)
    end

    it "ログインしていなければ 401" do
      create(:group_membership, group: group, user: user)
      cookies.delete("access_token")

      delete "/api/groups/#{group.id}/membership"

      expect(response).to have_http_status(:unauthorized)
      expect(GroupMembership.where(user_id: user.id).count).to eq(1)
    end
  end
end

RSpec.describe "グループの API：参加・退会の返事の件数", type: :request do
  include_context "退会すると取り消す申し込みの準備"
  before { sign_in(user) }

  %w[open approval].each do |policy|
    it "#{policy} の参加・申請の直後の applicationsToCancel は 0" do
      group.update!(join_policy: policy)
      put "/api/groups/#{group.id}/membership"
      expect(response).to have_http_status(:ok)
      expect(response.parsed_body.fetch("applicationsToCancel")).to eq(0)
      expect(response.parsed_body["myStatus"]).to eq(policy == "open" ? "member" : "pending")
    end
  end

  it "承認制のメンバーの参加の送り直しは今の件数を返す" do
    create(:group_membership, group: group, user: user)
    prepare_applications
    put "/api/groups/#{group.id}/membership"
    expect(response).to have_http_status(:ok)
    expect(response.parsed_body.fetch("applicationsToCancel")).to eq(3)
  end

  it "承認制を抜けた直後は 0 で、参加・待ち・開催中の申し込みは取り消される" do
    create(:group_membership, group: group, user: user)
    prepare_applications
    delete "/api/groups/#{group.id}/membership"
    expect(response).to have_http_status(:ok)
    expect(response.parsed_body).to include("applicationsToCancel" => 0, "myStatus" => nil)
    scope = EventParticipation.joins(event: :post).where(user: user, posts: { group_id: group.id })
    expect(scope.count).to eq(2) # 終了と中止だけ残る
  end
end
