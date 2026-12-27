require "rails_helper"

# 投稿を消す（post.md 4.5・7.2）
RSpec.describe "投稿の API：消す", type: :request do
  let(:user) { create(:user) }

  before { sign_in(user) }

  describe "DELETE /api/posts/{id}" do
    it "自分の投稿を消して 204" do
      mine = create(:post, user: user)

      delete "/api/posts/#{mine.id}"

      expect(response).to have_http_status(:no_content)
      expect(Post.exists?(mine.id)).to be(false)
    end

    it "画像のファイルを消す仕事を予約する", openapi: false do
      medium = create(:post_medium, post: create(:post, user: user))

      expect { delete "/api/posts/#{medium.post_id}" }
        .to have_enqueued_job(S3ObjectsDeleteJob).with([ medium.s3_key ])
    end

    it "他人の投稿は 404 で、消えない" do
      other = create(:post)

      delete "/api/posts/#{other.id}"

      expect(response).to have_http_status(:not_found)
      expect(response.parsed_body["code"]).to eq("POST_NOT_FOUND")
      expect(Post.exists?(other.id)).to be(true)
    end

    it "ログインしていなければ 401" do
      mine = create(:post, user: user)
      cookies.delete("access_token")

      delete "/api/posts/#{mine.id}"

      expect(response).to have_http_status(:unauthorized)
      expect(Post.exists?(mine.id)).to be(true)
    end
  end
end

# グループの管理者が、ほかの人の投稿を消す（GR-08。post.md 4.5）
RSpec.describe "投稿の API：グループの管理者が消す", type: :request, openapi: false do
  include GroupPostsHelpers
  let(:owner) { create(:user) }
  let(:author) { create(:group_membership, group: group).user }
  let(:group) { create(:group, :approval, owner: owner) }

  before { sign_in(owner) }

  def expect_not_found
    expect(response).to have_http_status(:not_found)
    expect(response.parsed_body["code"]).to eq("POST_NOT_FOUND")
  end

  it "ほかの人の投稿を消して 204。画像を消す仕事を予約する" do
    medium = create(:post_medium, post: create(:post, group: group, user: author))

    expect { delete "/api/posts/#{medium.post_id}" }
      .to have_enqueued_job(S3ObjectsDeleteJob).with([ medium.s3_key ])

    expect(response).to have_http_status(:no_content)
    expect(Post.exists?(medium.post_id)).to be(false)
  end

  it "ほかの人のイベントの投稿を消して 204。イベントと申し込みも消える" do
    event = group_event(group: group, user: author)
    create(:event_participation, event: event)

    delete "/api/posts/#{event.post_id}"

    expect(response).to have_http_status(:no_content)
    expect([ Event.count, EventParticipation.count ]).to eq([ 0, 0 ])
  end

  it "抜けた人の投稿も消せる" do
    target = create(:post, group: group, user: author)
    GroupMembership.where(group_id: group.id, user_id: author.id).delete_all

    delete "/api/posts/#{target.id}"

    expect(response).to have_http_status(:no_content)
  end

  %w[member other_owner].each do |role|
    it "#{role} は 404 で、消えない" do
      target = create(:post, group: group, user: author)
      actor = role == "other_owner" ? create(:group).owner : create(:user)
      create(:group_membership, group: group, user: actor)
      sign_in(actor)

      delete "/api/posts/#{target.id}"

      expect_not_found
      expect(Post.exists?(target.id)).to be(true)
    end
  end

  it "グループの外の投稿は、管理者でも 404" do
    group
    target = create(:post, user: author)

    delete "/api/posts/#{target.id}"

    expect_not_found
    expect(Post.exists?(target.id)).to be(true)
  end

  it "管理者でも、ほかの人の投稿を直せない（404）" do
    target = create(:post, group: group, user: author)

    patch "/api/posts/#{target.id}", params: { content: "書き換え" }, as: :json

    expect_not_found
    expect(target.reload.content).to eq("本文")
  end

  it "管理者でも、ほかの人のイベントは中止できない（404）" do
    event = group_event(group: group, user: author)

    post "/api/posts/#{event.post_id}/event_cancellation"

    expect_not_found
    expect(event.reload.canceled_at).to be_nil
  end
end
