RSpec.shared_examples "グループの中身を読む順番" do |section|
  let(:reader) { create(:user) }
  let(:private_group) { create(:group, :approval) }

  before { sign_in(reader) }

  it "401 は目印とグループの確認より先" do
    cookies.delete("access_token")
    get "/api/groups/0/#{section}", params: { cursor: "x" }
    expect(response).to have_http_status(:unauthorized)
  end

  [ "missing", "private" ].each do |kind|
    it "#{kind}：読めない目印の 400 が 404・409 より先", openapi: (kind == "missing" ? {} : false) do
      id = kind == "missing" ? 0 : private_group.id
      get "/api/groups/#{id}/#{section}", params: { cursor: "x" }
      expect(response).to have_http_status(:bad_request)
      expect(response.parsed_body["code"]).to eq("BAD_REQUEST")
    end
  end

  it "ないグループは 404" do
    get "/api/groups/0/#{section}"
    expect(response).to have_http_status(:not_found)
    expect(response.parsed_body.values_at("code", "message"))
      .to eq([ "GROUP_NOT_FOUND", "このグループは見つかりません" ])
  end

  %w[stranger pending left].each do |role|
    it "承認制の #{role} は 409", openapi: (role == "stranger" ? {} : false) do
      create(:group_membership, :pending, group: private_group, user: reader) if role == "pending"
      create(:group_membership, group: private_group, user: reader).destroy! if role == "left"
      get "/api/groups/#{private_group.id}/#{section}"
      expect(response).to have_http_status(:conflict)
      expect(response.parsed_body.values_at("code", "message"))
        .to eq([ "GROUP_MEMBERS_ONLY", "このグループの投稿はメンバーだけが見られます" ])
    end
  end

  it "誰でも入れるグループはメンバーでなくても読める", openapi: false do
    group = create(:group)
    get "/api/groups/#{group.id}/#{section}"
    expect(response).to have_http_status(:ok)
    expect(response.parsed_body).to eq("items" => [], "nextCursor" => nil)
  end
end
