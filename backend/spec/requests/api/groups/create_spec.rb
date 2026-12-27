require "rails_helper"

# グループを作る（GR-01。group.md 4.1・7.1）
RSpec.describe "グループの API：作る", type: :request do
  let(:user) { create(:user, username: "taro") }

  before { sign_in(user) }

  def create_group(**body)
    post "/api/groups", params: { name: "読書会", joinPolicy: "open", **body }, as: :json
  end

  def errors
    response.parsed_body["errors"]
  end

  describe "POST /api/groups" do
    it "201 で Group を返す。作った人は管理者で、メンバー数は1" do
      freeze_time do
        create_group(description: "本の話をする会", joinPolicy: "approval")

        expect(response).to have_http_status(:created)
        expect(response.parsed_body).to eq(
          "id" => Group.sole.id, "name" => "読書会", "description" => "本の話をする会", "joinPolicy" => "approval",
          "memberCount" => 1,
          "owner" => { "id" => user.id, "username" => "taro", "displayName" => user.display_name, "iconUrl" => nil },
          "myStatus" => "owner", "createdAt" => Time.current.utc.iso8601(3), "applicationsToCancel" => 0
        )
        expect(response.body).not_to include(user.email)
      end
    end

    it "説明がなければ null。同じ名前のグループがあっても作れる" do
      create(:group, name: "読書会")

      create_group

      expect(response).to have_http_status(:created)
      expect(response.parsed_body["description"]).to be_nil
    end

    it "入力の誤りは 422 で、項目ごとの文言を返し、何も作らない" do
      post "/api/groups", params: { name: "　", description: "あ" * 501 }, as: :json

      expect(response).to have_http_status(:unprocessable_content)
      expect(response.parsed_body["code"]).to eq("VALIDATION_ERROR")
      expect(errors).to contain_exactly(
        { "field" => "name", "message" => "グループ名を入力してください" },
        { "field" => "description", "message" => "説明は500文字以内で入力してください" },
        { "field" => "joinPolicy", "message" => "参加方法を選んでください" }
      )
      expect([ Group.count, GroupMembership.count ]).to eq([ 0, 0 ])
    end

    it "知らない参加方法は 422", openapi: false do
      create_group(joinPolicy: "secret")

      expect(response).to have_http_status(:unprocessable_content)
      expect(errors).to eq([ { "field" => "joinPolicy", "message" => "参加方法を選んでください" } ])
    end

    it "送れるのは名前・説明・参加方法だけ（管理者は指定できない）", openapi: false do
      other = create(:user)

      create_group(ownerId: other.id, owner_id: other.id)

      expect(Group.sole.owner_id).to eq(user.id)
    end

    it "ログインしていなければ 401" do
      cookies.delete("access_token")

      create_group

      expect(response).to have_http_status(:unauthorized)
      expect(Group.count).to eq(0)
    end
  end
end
