require "rails_helper"

RSpec.describe "グループの API：投稿できる場所", type: :request do
  include GroupPostsHelpers
  let(:user) { create(:user) }
  before { sign_in(user) }

  it "参加中だけを名前の正規形と id の昇順で、20件を超えて全部返す" do
    own = create(:group, owner: user, name: "Ｚ")
    groups = 21.times.map do |i|
      create(:group, name: i.even? ? "Ａ" : "a", join_policy: i.even? ? "open" : "approval").tap do |group|
        create(:group_membership, group: group, user: user)
      end
    end
    create(:group_membership, :pending, group: create(:group, :approval), user: user)
    create(:group)
    expected = (groups + [ own ]).sort_by { |group| [ group.name_normalized, group.id ] }

    get "/api/groups/postable"

    expect(response).to have_http_status(:ok)
    expect(response.parsed_body).to eq("items" => expected.map { |group| group_option(group) })
  end

  it "0件では items だけの空配列", openapi: false do
    get "/api/groups/postable"
    expect(response).to have_http_status(:ok)
    expect(response.parsed_body).to eq("items" => [])
  end

  it "未ログインでは 401" do
    cookies.delete("access_token")
    get "/api/groups/postable"
    expect(response).to have_http_status(:unauthorized)
  end
end
