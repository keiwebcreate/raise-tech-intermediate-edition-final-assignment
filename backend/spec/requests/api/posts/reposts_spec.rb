require "rails_helper"

# リポストした人の一覧（repost.md 4.3・7章）
RSpec.describe "投稿の API：リポストした人の一覧", type: :request do
  include AccountDeletionHelpers

  let(:user) { create(:user, username: "myself") }
  let!(:target) { create(:post) }

  before { sign_in(user) }

  def likers(params = {}, id: target.id)
    get "/api/posts/#{id}/reposts", params: params
  end

  def names
    response.parsed_body["items"].map { |item| item["username"] }
  end

  def like(by)
    create(:repost, post: target, user: by)
  end

  describe "GET /api/posts/{id}/reposts" do
    it "リポストの行を読んだ直後に1人が退会しても200で残りの人だけを返す", openapi: false do
      others = create_list(:user, 3)
      others.each { |other| like(other) }
      hook = sql_hook(/\ASELECT `reposts`\.\* FROM `reposts`.*LIMIT/m, on: :finish) do
        User.where(id: others[1].id).delete_all
      end

      begin
        with_sql_hook(hook) { likers }
      ensure
        expect(hook.count).to eq(1)
      end

      expect(response).to have_http_status(:ok)
      expect(names).to eq([ others.last.username, others.first.username ])
      expect(response.parsed_body.fetch("nextCursor")).to be_nil
    end

    it "新しくリポストした順に返す（登録の順や id の順ではない）。ほかの投稿のリポストは混ざらない" do
      first, second, third = %w[aaa bbb ccc].map { |name| create(:user, username: name) }
      [ second, third, first ].each { |other| like(other) }
      create(:repost)

      likers

      expect(response).to have_http_status(:ok)
      expect(names).to eq(%w[aaa ccc bbb])
      expect(response.parsed_body["nextCursor"]).to be_nil
    end

    it "取り消して押し直した人は、一番上に出る", openapi: false do
      first, second = %w[aaa bbb].map { |name| create(:user, username: name) }
      again = like(first)
      like(second)
      again.destroy!
      like(first)

      likers

      expect(names).to eq(%w[aaa bbb])
    end

    it "following・followedBy は見ている自分から見た値。自分の行は isMe" do
      followed = create(:user, username: "followed", display_name: "花子", bio: "本が好き")
      follower = create(:user, username: "follower")
      create(:follow, follower: user, following: followed)
      create(:follow, follower: follower, following: user)
      [ followed, follower, user ].each { |other| like(other) }

      likers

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
      others.each { |other| like(other) }

      Prosopite.pause do
        likers
        expect(names).to eq(others.reverse.first(20).map(&:username))

        likers({ cursor: response.parsed_body["nextCursor"] })
        expect(names).to eq([ others.first.username ])
        expect(response.parsed_body["nextCursor"]).to be_nil
      end
    end

    it "20件ちょうどなら nextCursor は null", openapi: false do
      20.times { like(create(:user)) }

      likers

      expect(response.parsed_body["items"].size).to eq(20)
      expect(response.parsed_body["nextCursor"]).to be_nil
    end

    it "リポストがなければ空" do
      likers

      expect(response.parsed_body).to eq("items" => [], "nextCursor" => nil)
    end

    it "読めない目印は、投稿がなくても 400" do
      likers({ cursor: "xxx" }, id: 0)

      expect(response).to have_http_status(:bad_request)
    end

    it "ない投稿は 404" do
      likers(id: 0)

      expect(response).to have_http_status(:not_found)
      expect(response.parsed_body["code"]).to eq("POST_NOT_FOUND")
    end

    it "見せる相手（Post.visible_to）を通して探す", openapi: false do
      expect(Post).to receive(:visible_to).with(user).and_call_original

      likers
    end

    it "ログインしていなければ 401" do
      cookies.delete("access_token")

      likers

      expect(response).to have_http_status(:unauthorized)
    end
  end
end

RSpec.describe "リポスト一覧のパス（#112）", type: :request, openapi: false do
  it "問い合わせの Id 配列でもパスの投稿の人だけを返す" do
    viewer = create(:user)
    target = create(:post)
    other = create(:post)
    row = create(:repost, post: target)
    create(:repost, post: other)
    sign_in(viewer)
    get "/api/posts/#{target.id}/reposts?Id[]=#{target.id}&Id[]=#{other.id}"
    expect(response).to have_http_status(:ok)
    expect(response.parsed_body.fetch("items").map { |item| item["id"] }).to eq([ row.user_id ])
  end
end
