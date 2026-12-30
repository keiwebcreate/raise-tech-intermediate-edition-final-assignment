require "rails_helper"

# プロフィールの基本（detailed-design.md 3.1）
RSpec.describe "ユーザーの API：プロフィール", type: :request do
  let(:user) { create(:user, username: "myself") }
  let(:taro) { create(:user, username: "taro", display_name: "山田太郎") }

  before { sign_in(user) }

  describe "GET /api/users/{username}" do
    it "名前・自己紹介・登録した日・フォローの数と状態・読了した冊数（公開の記録だけ）を返す" do
      taro.update!(bio: "本が好き")
      create(:follow, follower: user, following: taro)
      create(:follow, follower: taro, following: user)
      create(:follow, follower: taro)

      create(:bookshelf_entry, user: taro, status: "read")
      create(:bookshelf_entry, user: taro, status: "read")
      create(:bookshelf_entry, user: taro, status: "reading")
      create(:bookshelf_entry, user: taro, status: "read", is_public: false)

      get "/api/users/taro"

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body).to eq(
        "id" => taro.id, "username" => "taro", "displayName" => "山田太郎", "iconUrl" => nil, "isMe" => false,
        "following" => true, "followedBy" => true, "bio" => "本が好き", "joinedAt" => taro.created_at.iso8601(3),
        "followingCount" => 2, "followerCount" => 1, "readCount" => 2, "draftCount" => nil
      )
    end

    it "自分は isMe が true。自分だけの記録は本人が見ても数えない", openapi: false do
      create(:bookshelf_entry, user: user, status: "read", is_public: false)

      get "/api/users/myself"

      expect(response.parsed_body).to include("isMe" => true, "readCount" => 0, "draftCount" => 0)
    end

    it "大文字で指定しても同じ人", openapi: false do
      taro

      get "/api/users/TARO"

      expect(response.parsed_body["id"]).to eq(taro.id)
    end

    it "me は自分のプロフィール" do
      create(:follow, follower: user, following: taro)

      get "/api/users/me"

      expect(response.parsed_body).to include("username" => "myself", "isMe" => true, "following" => false,
                                              "followedBy" => false, "followingCount" => 1, "followerCount" => 0)
    end

    it "下書きの数は本人の件数だけで、他人には必ず null", openapi: false do
      create_list(:article_draft, 2, user: user)
      create_list(:article_draft, 3, user: taro)
      Prosopite.pause do
        get "/api/users/me"
        expect(response).to have_http_status(:ok)
        expect(response.parsed_body.fetch("draftCount")).to eq(2)
        get "/api/users/#{user.username}"
        expect(response.parsed_body.fetch("draftCount")).to eq(2)
        get "/api/users/#{taro.username}"
        expect(response).to have_http_status(:ok)
        expect(response.parsed_body).to have_key("draftCount")
        expect(response.parsed_body.fetch("draftCount")).to be_nil
      end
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
