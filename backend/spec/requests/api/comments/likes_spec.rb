require "rails_helper"

# コメント・返信にいいねした人の一覧（like.md 4.3・4.4・7章）
RSpec.describe "コメントの API：いいねした人の一覧", type: :request do
  let(:user) { create(:user, username: "myself") }
  let!(:target) { create(:comment) }

  before { sign_in(user) }

  def likers(params = {}, id: target.id)
    get "/api/comments/#{id}/likes", params: params
  end

  def names
    response.parsed_body["items"].map { |item| item["username"] }
  end

  def like(by, comment: target)
    create(:comment_like, comment: comment, user: by)
  end

  describe "GET /api/comments/{id}/likes" do
    it "新しくいいねした順に返す。following・followedBy は見ている自分から見た値" do
      followed = create(:user, username: "followed", display_name: "花子", bio: "本が好き")
      follower = create(:user, username: "follower")
      create(:follow, follower: user, following: followed)
      create(:follow, follower: follower, following: user)
      [ followed, follower, user ].each { |other| like(other) }
      create(:comment_like)

      likers

      expect(response).to have_http_status(:ok)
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

    it "返信にいいねした人も返す", openapi: false do
      reply = create(:comment, parent_comment: target)
      like(create(:user, username: "aaa"), comment: reply)

      likers(id: reply.id)

      expect(names).to eq(%w[aaa])
    end

    it "21件なら続きがある", openapi: false do
      others = create_list(:user, 21)
      others.each { |other| like(other) }

      Prosopite.pause do
        likers
        expect(names).to eq(others.reverse.first(20).map(&:username))

        likers({ cursor: response.parsed_body["nextCursor"] })
        expect(names).to eq([ others.first.username ])
        expect(response.parsed_body["nextCursor"]).to be_nil
      end
    end

    it "読めない目印は、コメントがなくても 400" do
      likers({ cursor: "xxx" }, id: 0)

      expect(response).to have_http_status(:bad_request)
    end

    it "ないコメントは 404" do
      likers(id: 0)

      expect(response).to have_http_status(:not_found)
      expect(response.parsed_body["code"]).to eq("COMMENT_NOT_FOUND")
    end

    it "ログインしていなければ 401" do
      cookies.delete("access_token")

      likers

      expect(response).to have_http_status(:unauthorized)
    end
  end
end
