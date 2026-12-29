require "rails_helper"

# 投稿のリポスト・取り消し（repost.md 4.1・7章）
RSpec.describe "投稿の API：リポスト", type: :request do
  # 1つの例で同じ API を何回も呼ぶので、N+1 の見張りは呼ぶ所だけ止める
  def repeat
    Prosopite.pause { yield }
  end

  let(:user) { create(:user) }
  let!(:target) { create(:post) }

  before { sign_in(user) }

  describe "PUT /api/posts/{id}/repost" do
    it "リポストして、ほかの人の分も入った数を返す" do
      create(:repost, post: target)
      create(:repost)

      put "/api/posts/#{target.id}/repost"

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body).to eq("reposted" => true, "repostCount" => 2)
      expect(Repost.exists?(post: target, user: user)).to be(true)
    end

    it "2回呼んでも数は同じ", openapi: false do
      repeat { 2.times { put "/api/posts/#{target.id}/repost" } }

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body).to eq("reposted" => true, "repostCount" => 1)
    end

    it "問い合わせで id を上書きしようとしても、ほかの投稿の数は混ざらない", openapi: false do
      other = create(:post)
      create_list(:repost, 2, post: other)

      repeat do
        put "/api/posts/#{target.id}/repost?id=#{target.id}&Id[]=#{target.id}&Id[]=#{other.id}"
        expect(response.parsed_body).to eq("reposted" => true, "repostCount" => 1)

        delete "/api/posts/#{target.id}/repost?id=#{target.id}&Id[]=#{target.id}&Id[]=#{other.id}"
        expect(response.parsed_body).to eq("reposted" => false, "repostCount" => 0)
      end
    end

    it "自分の投稿にもリポストできる", openapi: false do
      put "/api/posts/#{create(:post, user: user).id}/repost"

      expect(response.parsed_body).to eq("reposted" => true, "repostCount" => 1)
    end

    it "ない投稿は 404" do
      put "/api/posts/0/repost"

      expect(response).to have_http_status(:not_found)
      expect(response.parsed_body).to eq("code" => "POST_NOT_FOUND", "message" => "この投稿は見つかりません",
                                         "errors" => [])
    end

    it "数字でない id は 404", openapi: false do
      put "/api/posts/#{target.id}abc/repost"

      expect(response).to have_http_status(:not_found)
      expect(Repost.count).to eq(0)
    end

    it "ログインしていなければ 401" do
      cookies.delete("access_token")

      put "/api/posts/#{target.id}/repost"

      expect(response).to have_http_status(:unauthorized)
      expect(Repost.count).to eq(0)
    end
  end

  describe "DELETE /api/posts/{id}/repost" do
    it "リポストを取り消して、残りの数を返す" do
      create(:repost, post: target, user: user)
      create(:repost, post: target)

      delete "/api/posts/#{target.id}/repost"

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body).to eq("reposted" => false, "repostCount" => 1)
    end

    it "リポストしていなくても 200", openapi: false do
      delete "/api/posts/#{target.id}/repost"

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body).to eq("reposted" => false, "repostCount" => 0)
    end

    it "ない投稿は 404" do
      delete "/api/posts/0/repost"

      expect(response).to have_http_status(:not_found)
      expect(response.parsed_body["code"]).to eq("POST_NOT_FOUND")
    end

    it "ログインしていなければ 401" do
      create(:repost, post: target, user: user)
      cookies.delete("access_token")

      delete "/api/posts/#{target.id}/repost"

      expect(response).to have_http_status(:unauthorized)
      expect(Repost.count).to eq(1)
    end
  end
end

RSpec.describe "リポストAPIの権限とパス（#112 受け渡し4）", type: :request, openapi: false do
  %w[delete get].product(%w[author member stranger]).each do |verb, role|
    it "#{verb} の承認制投稿は #{role} に見えるかで判定し、他人の行は残る" do
      author = create(:user)
      group = create(:group, :approval, owner: author)
      user = role == "author" ? author : create(:user)
      create(:group_membership, group: group, user: user) if role == "member"
      target = create(:post, user: author, group: group)
      mine = create(:repost, post: target, user: user)
      other = create(:repost, post: target)
      sign_in(user)
      suffix = verb == "get" ? "reposts" : "repost"
      public_send(verb, "/api/posts/#{target.id}/#{suffix}")
      if role == "stranger"
        expect(response).to have_http_status(:not_found)
        expect(response.parsed_body["code"]).to eq("POST_NOT_FOUND")
        expect(Repost.ids).to contain_exactly(mine.id, other.id)
      else
        expect(response).to have_http_status(:ok)
        if verb == "get"
          expect(response.parsed_body.fetch("items").map { |item| item["id"] }).to eq([ other.user_id, user.id ])
        else
          expect(response.parsed_body).to eq("reposted" => false, "repostCount" => 1)
          expect(Repost.ids).to eq([ other.id ])
        end
      end
    end
  end

  %w[put delete get].each do |verb|
    it "#{verb} は X-User-Id が違えば409で何も変えない" do
      user = create(:user)
      target = create(:post)
      sign_in(user)
      suffix = verb == "get" ? "reposts" : "repost"
      public_send(verb, "/api/posts/#{target.id}/#{suffix}", headers: { "X-User-Id" => (user.id + 1).to_s })
      expect(response).to have_http_status(:conflict)
      expect(response.parsed_body["code"]).to eq("USER_CHANGED")
      expect(Repost.count).to eq(0)
      expect(Notification.count).to eq(0)
    end
  end

  %w[author member stranger].each do |role|
    it "承認制の #{role} は作成を拒み、行と通知は増えない" do
      group = create(:group, :approval)
      author = create(:user)
      user = role == "author" ? author : create(:user)
      create(:group_membership, group: group, user: user) if role == "member"
      target = create(:post, group: group, user: author)
      sign_in(user)
      put "/api/posts/#{target.id}/repost"
      expect(response).to have_http_status(role == "stranger" ? :not_found : :conflict)
      expect(response.parsed_body).to eq(
        "code" => (role == "stranger" ? "POST_NOT_FOUND" : "REPOST_NOT_ALLOWED"),
        "message" => (role == "stranger" ? "この投稿は見つかりません" : "メンバー限定の投稿はリポストできません"),
        "errors" => []
      )
      expect([ Repost.count, Notification.count ]).to eq([ 0, 0 ])
    end
  end

  it "本文の Id 配列でもパスの投稿だけを変更し数える" do
    user = create(:user)
    target = create(:post)
    other = create(:post)
    kept = create(:repost, post: other, user: user)
    sign_in(user)
    Prosopite.pause do
      put "/api/posts/#{target.id}/repost", params: { Id: [ target.id, other.id ] }, as: :json
      expect(response).to have_http_status(:ok)
      expect(response.parsed_body).to eq("reposted" => true, "repostCount" => 1)
      delete "/api/posts/#{target.id}/repost", params: { Id: [ target.id, other.id ] }, as: :json
      expect(response.parsed_body).to eq("reposted" => false, "repostCount" => 0)
    end
    expect(Repost.ids).to eq([ kept.id ])
  end

  it "サービスからの本人退会による外部キー違反は401" do
    user = create(:user)
    target = create(:post)
    sign_in(user)
    allow(RepostCreator).to receive(:call) do
      User.where(id: user.id).delete_all
      raise ActiveRecord::InvalidForeignKey
    end
    put "/api/posts/#{target.id}/repost"
    expect(response).to have_http_status(:unauthorized)
    expect(response.parsed_body["code"]).to eq("UNAUTHENTICATED")
    expect(Repost.count).to eq(0)
  end
end
