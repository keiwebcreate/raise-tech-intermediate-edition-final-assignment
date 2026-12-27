require "rails_helper"

# グループの一覧（GR-02。group.md 4.2・7.1）
RSpec.describe "グループの API：一覧", type: :request do
  let(:user) { create(:user) }
  let(:owner) { create(:user, username: "owner") }

  before { sign_in(user) }

  def list(params = {})
    get "/api/groups", params: params
  end

  def items
    response.parsed_body["items"]
  end

  def names
    items.map { |item| item["name"] }
  end

  describe "GET /api/groups?tab=explore" do
    it "新しく作られた順の Group を返す。メンバー数と自分の立場はグループごと" do
      older = create(:group, owner: owner, name: "古い", created_at: 1.day.ago)
      create_list(:group_membership, 2, group: older)
      newer = create(:group, :approval, owner: owner, name: "新しい", description: "本の話")
      create(:group_membership, :pending, group: newer, user: user)
      own = create(:group, owner: user, name: "自分の", created_at: 2.days.ago)

      list(tab: "explore")

      expect(response).to have_http_status(:ok)
      expect(items.map { |item| item.values_at("id", "name", "memberCount", "myStatus") }).to eq([
        [ newer.id, "新しい", 1, "pending" ], [ older.id, "古い", 3, nil ], [ own.id, "自分の", 1, "owner" ]
      ])
      expect(items.first["owner"]["username"]).to eq("owner")
      expect(response.parsed_body["nextCursor"]).to be_nil
      expect(response.body).not_to include(owner.email)
    end

    it "q で名前を探す" do
      create(:group, owner: owner, name: "Ruby の会")
      create(:group, owner: owner, name: "料理の会")

      list(tab: "explore", q: "ｒｕｂｙ")

      expect(names).to eq([ "Ruby の会" ])
    end

    it "51文字の q は 422" do
      list(tab: "explore", q: "あ" * 51)

      expect(response).to have_http_status(:unprocessable_content)
      expect(response.parsed_body["errors"])
        .to eq([ { "field" => "q", "message" => "検索する言葉は50文字以内で入力してください" } ])
    end

    it "21件なら続きがある", openapi: false do
      groups = create_list(:group, 21, owner: owner)

      Prosopite.pause do
        list(tab: "explore")
        expect(items.map { |item| item["id"] }).to eq(groups.reverse.first(20).map(&:id))

        list(tab: "explore", cursor: response.parsed_body["nextCursor"])
        expect(items.map { |item| item["id"] }).to eq([ groups.first.id ])
        expect(response.parsed_body["nextCursor"]).to be_nil
      end
    end

    it "20件ちょうどなら nextCursor は null", openapi: false do
      create_list(:group, 20, owner: owner)

      list(tab: "explore")

      expect(items.size).to eq(20)
      expect(response.parsed_body["nextCursor"]).to be_nil
    end
  end

  describe "GET /api/groups（参加中）" do
    before do
      joined = create(:group, owner: owner, name: "参加した")
      create(:group_membership, group: joined, user: user, joined_at: 1.day.ago)
      create_list(:group_membership, 2, group: joined)
      requested = create(:group, :approval, owner: owner, name: "申請した")
      create(:group_membership, :pending, group: requested, user: user)
      create(:group, owner: user, name: "作った")
      create(:group, owner: owner, name: "関係ない")
    end

    it "tab がなければ参加中。メンバーのグループのあとに承認待ち" do
      list

      expect(response).to have_http_status(:ok)
      expect(items.map { |item| item.values_at("name", "memberCount", "myStatus") }).to eq([
        [ "作った", 1, "owner" ], [ "参加した", 4, "member" ], [ "申請した", 1, "pending" ]
      ])
    end

    it "tab=joined は同じ。q は使わない", openapi: false do
      list(tab: "joined", q: "作った")

      expect(names).to eq(%w[作った 参加した 申請した])
    end

    it "区切りをまたぐ続きを読める", openapi: false do
      Array.new(19) { create(:group, owner: user) }

      Prosopite.pause do
        list
        cursor = response.parsed_body["nextCursor"]
        list(cursor: cursor)

        expect(names).to eq(%w[参加した 申請した])
        expect(response.parsed_body["nextCursor"]).to be_nil
      end
    end
  end

  describe "断る" do
    [ "all", "", "Joined" ].each do |tab|
      it "知らない tab（#{tab.inspect}）は 400" do
        list(tab: tab)

        expect(response).to have_http_status(:bad_request)
      end
    end

    %w[joined explore].each do |tab|
      it "読めない目印は 400（#{tab}）", openapi: false do
        list(tab: tab, cursor: "xxx")

        expect(response).to have_http_status(:bad_request)
      end
    end

    it "ログインしていなければ 401" do
      cookies.delete("access_token")

      list

      expect(response).to have_http_status(:unauthorized)
    end
  end
end

RSpec.describe "グループの API：一覧には取り消し件数を含めない", type: :request, openapi: false do
  %w[joined explore].each do |tab|
    it "#{tab} の Group には applicationsToCancel のキーがない" do
      user = create(:user)
      group = create(:group, :approval)
      create(:group_membership, group: group, user: user)
      sign_in(user)
      get "/api/groups", params: { tab: tab }
      expect(response).to have_http_status(:ok)
      expect(response.parsed_body.fetch("items").map { |item| item["id"] }).to include(group.id)
      expect(response.parsed_body.fetch("items")).to all(satisfy { |item| !item.key?("applicationsToCancel") })
    end
  end
end
