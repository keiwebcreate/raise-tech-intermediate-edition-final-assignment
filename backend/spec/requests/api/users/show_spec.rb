require "rails_helper"

# プロフィールの基本（detailed-design.md 3.1。フォローの項目は作る順4で足す）
RSpec.describe "ユーザーの API：プロフィール", type: :request do
  let(:user) { create(:user, username: "myself") }
  let(:taro) { create(:user, username: "taro", display_name: "山田太郎") }

  before { sign_in(user) }

  describe "GET /api/users/{username}" do
    it "名前・登録した日・読了した冊数（公開の記録だけ）を返す" do
      create(:bookshelf_entry, user: taro, status: "read")
      create(:bookshelf_entry, user: taro, status: "read")
      create(:bookshelf_entry, user: taro, status: "reading")
      create(:bookshelf_entry, user: taro, status: "read", is_public: false)

      get "/api/users/taro"

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body).to eq(
        "id" => taro.id, "username" => "taro", "displayName" => "山田太郎", "iconUrl" => nil, "isMe" => false,
        "bio" => nil, "joinedAt" => taro.created_at.iso8601(3), "readCount" => 2
      )
    end

    it "自分は isMe が true。自分だけの記録は本人が見ても数えない", openapi: false do
      create(:bookshelf_entry, user: user, status: "read", is_public: false)

      get "/api/users/myself"

      expect(response.parsed_body).to include("isMe" => true, "readCount" => 0)
    end

    it "大文字で指定しても同じ人", openapi: false do
      taro

      get "/api/users/TARO"

      expect(response.parsed_body["id"]).to eq(taro.id)
    end

    it "いない人は 404" do
      get "/api/users/nobody"

      expect(response).to have_http_status(:not_found)
      expect(response.parsed_body).to eq("code" => "USER_NOT_FOUND", "message" => "このアカウントは存在しません", "errors" => [])
    end

    it "ログインしていなければ 401" do
      cookies.delete("access_token")

      get "/api/users/taro"

      expect(response).to have_http_status(:unauthorized)
    end
  end
end
