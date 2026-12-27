require "rails_helper"

# フォロー・フォロワーの一覧（profile.md 4.5・7.2）
RSpec.describe "ユーザーの API：フォロー・フォロワーの一覧", type: :request do
  let(:user) { create(:user, username: "myself") }
  let(:owner) { create(:user, username: "owner") }

  before { sign_in(user) }

  def names
    response.parsed_body["items"].map { |item| item["username"] }
  end

  %w[following followers].each do |list|
    describe "GET /api/users/{username}/#{list}" do
      # 一覧の持ち主と相手を結ぶ
      define_method(:connect) do |other|
        if list == "following"
          create(:follow, follower: owner, following: other)
        else
          create(:follow, follower: other, following: owner)
        end
      end

      it "新しくフォローした順に返す（登録の順や id の順ではない）" do
        first, second, third = %w[aaa bbb ccc].map { |name| create(:user, username: name) }
        [ second, third, first ].each { |other| connect(other) }

        get "/api/users/owner/#{list}"

        expect(response).to have_http_status(:ok)
        expect(names).to eq(%w[aaa ccc bbb])
        expect(response.parsed_body["nextCursor"]).to be_nil
      end

      it "following・followedBy は見ている自分から見た値。自分の行は isMe" do
        followed = create(:user, username: "followed", display_name: "花子", bio: "本が好き")
        follower = create(:user, username: "follower")
        create(:follow, follower: user, following: followed)
        create(:follow, follower: follower, following: user)
        [ followed, follower, user ].each { |other| connect(other) }

        get "/api/users/owner/#{list}"

        expect(response.parsed_body["items"]).to eq([
          { "id" => user.id, "username" => "myself", "displayName" => user.display_name, "iconUrl" => nil,
            "isMe" => true, "following" => false, "followedBy" => false, "bio" => nil },
          { "id" => follower.id, "username" => "follower", "displayName" => follower.display_name, "iconUrl" => nil,
            "isMe" => false, "following" => false, "followedBy" => true, "bio" => nil },
          { "id" => followed.id, "username" => "followed", "displayName" => "花子", "iconUrl" => nil,
            "isMe" => false, "following" => true, "followedBy" => false, "bio" => "本が好き" }
        ])
        expect(response.body).not_to include(followed.email)
      end

      it "21件なら続きがある", openapi: false do
        others = Array.new(21) { create(:user) }
        others.each { |other| connect(other) }

        Prosopite.pause do
          get "/api/users/owner/#{list}"
          expect(names).to eq(others.reverse.first(20).map(&:username))
          cursor = response.parsed_body["nextCursor"]

          get "/api/users/owner/#{list}", params: { cursor: cursor }
          expect(names).to eq([ others.first.username ])
          expect(response.parsed_body["nextCursor"]).to be_nil
        end
      end

      it "20件ちょうどなら nextCursor は null", openapi: false do
        20.times { connect(create(:user)) }

        get "/api/users/owner/#{list}"

        expect(response.parsed_body["items"].size).to eq(20)
        expect(response.parsed_body["nextCursor"]).to be_nil
      end

      it "読めない目印は、人がいなくても 400", openapi: false do
        get "/api/users/nobody/#{list}", params: { cursor: "xxx" }

        expect(response).to have_http_status(:bad_request)
      end

      it "いない人は 404" do
        get "/api/users/nobody/#{list}"

        expect(response).to have_http_status(:not_found)
        expect(response.parsed_body["code"]).to eq("USER_NOT_FOUND")
      end

      it "ログインしていなければ 401" do
        cookies.delete("access_token")

        get "/api/users/owner/#{list}"

        expect(response).to have_http_status(:unauthorized)
      end
    end
  end
end
