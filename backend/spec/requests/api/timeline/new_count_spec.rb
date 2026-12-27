require "rails_helper"

# 新しい投稿の数（timeline.md 3.2・7章）
RSpec.describe "タイムラインの API：新しい投稿の数", type: :request do
  let(:user) { create(:user) }

  before { sign_in(user) }

  def new_count(params = {})
    get "/api/timeline/new_count", params: params
  end

  describe "GET /api/timeline/new_count" do
    it "since より新しい、自分以外の投稿の数を返す" do
      top = create(:post, created_at: 1.hour.ago)
      create(:post, created_at: 1.minute.ago)
      create(:post, user: user, created_at: 1.minute.ago)

      new_count(tab: "all", since: top.reload.cursor)

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body).to eq("count" => 1)
    end

    it "since がなければ、自分以外の全部を数える" do
      create(:post)

      new_count

      expect(response.parsed_body).to eq("count" => 1)
    end

    it "tab=following は、フォローしている人の新しい投稿だけを数える", openapi: false do
      followed = create(:user)
      create(:follow, follower: user, following: followed)
      create(:post, user: followed)
      create(:post, user: user)
      create(:post)

      new_count(tab: "following")

      expect(response.parsed_body).to eq("count" => 1)
    end

    it "知らない tab は 400" do
      new_count(tab: "xxx")

      expect(response).to have_http_status(:bad_request)
    end

    it "読めない since は 400" do
      new_count(since: "%%%")

      expect(response).to have_http_status(:bad_request)
    end

    it "ログインしていなければ 401" do
      cookies.delete("access_token")

      new_count

      expect(response).to have_http_status(:unauthorized)
    end
  end
end

RSpec.describe "タイムラインの API：グループの新しい数", type: :request do
  it "groups を受け、参加中のグループの新しい他人だけ数える", openapi: { description: "自分以外の新しい投稿を数える（since がなければ全部）。tab=groups は、参加中のグループの投稿だけ" } do
    user = create(:user)
    group = create(:group)
    create(:group_membership, group: group, user: user)
    anchor = create(:post, group: group, created_at: 1.day.ago)
    create(:post, group: group)
    create(:post, group: group, user: user)
    create(:post)
    create(:post, group: create(:group))
    sign_in(user)
    get "/api/timeline/new_count", params: { tab: "groups", since: anchor.reload.cursor }
    expect(response).to have_http_status(:ok)
    expect(response.parsed_body).to eq("count" => 1)
  end

  [ "", [ "groups" ] ].each do |tab|
    it "tab=#{tab.inspect} は今までどおり400", openapi: false do
      sign_in(create(:user))
      get "/api/timeline/new_count", params: { tab: tab }
      expect(response).to have_http_status(:bad_request)
      expect(response.parsed_body["code"]).to eq("BAD_REQUEST")
    end
  end
end
