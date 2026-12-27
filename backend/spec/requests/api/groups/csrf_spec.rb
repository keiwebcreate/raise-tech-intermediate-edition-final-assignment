require "rails_helper"

# グループを作る・参加・退会・承認・お断りは、CSRF のトークンが要る（group.md 7章）
RSpec.describe "グループの API：CSRF", type: :request, openapi: false do
  around do |example|
    original = ApplicationController.allow_forgery_protection
    ApplicationController.allow_forgery_protection = true
    # 1つの例で同じ API を何回も呼ぶので、N+1 の見張り（Prosopite）は止める
    Prosopite.pause { example.run }
  ensure
    ApplicationController.allow_forgery_protection = original
  end

  let(:owner) { create(:user) }
  let(:group) { create(:group, :approval, owner: owner) }
  let!(:applicant) do
    create(:user, username: "applicant").tap do |applicant|
      create(:group_membership, :pending, group: group, user: applicant)
    end
  end
  let(:user) { create(:user) }

  def statuses
    GroupMembership.where(group_id: group.id).order(:id).pluck(:user_id, :status)
  end

  def change_requests
    [ ->(headers) { post "/api/groups", params: { name: "新しい会", joinPolicy: "open" }, as: :json, headers: headers },
      ->(headers) { put "/api/groups/#{group.id}/membership", headers: headers },
      ->(headers) { delete "/api/groups/#{group.id}/membership", headers: headers } ]
  end

  def owner_requests
    [ ->(headers) { put "/api/groups/#{group.id}/members/applicant", headers: headers },
      ->(headers) { delete "/api/groups/#{group.id}/requests/applicant", headers: headers } ]
  end

  def token_headers
    get "/api/auth/csrf"
    { "X-CSRF-Token" => cookies["XSRF-TOKEN"] }
  end

  it "トークンがなければ、5つとも 403 で何も変わらない" do
    group
    expect do
      sign_in(user)
      change_requests.each do |request|
        request.call({})
        expect(response).to have_http_status(:forbidden)
      end
      sign_in(owner)
      owner_requests.each do |request|
        request.call({})
        expect(response).to have_http_status(:forbidden)
      end
    end.not_to change { [ Group.count, statuses ] }
  end

  it "トークンがあれば通る" do
    sign_in(user)
    change_requests.each do |request|
      request.call(token_headers)
      expect(response).to be_successful
    end

    sign_in(owner)
    approve, reject = owner_requests
    approve.call(token_headers)
    expect(response).to have_http_status(:ok)

    GroupMembership.where(user_id: applicant.id).update_all(status: "pending", joined_at: nil)
    reject.call(token_headers)
    expect(response).to have_http_status(:no_content)
  end
end
