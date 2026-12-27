require "rails_helper"

# グループを消す（GR-09。group.md 4.9・7.3）。管理者だけ
RSpec.describe "グループの API：削除", type: :request do
  include GroupPostsHelpers

  let(:owner) { create(:user) }
  let(:group) { create(:group, :approval, owner: owner) }
  let!(:member) { create(:group_membership, group: group).user }

  before { sign_in(owner) }

  def destroy_group(target = group, headers: {})
    delete "/api/groups/#{target.id}", headers: headers
  end

  describe "DELETE /api/groups/{id}" do
    it "204 で、グループと中の投稿・コメント・イベントが消え、画像を消す仕事が予約される" do
      post = create(:post, group: group, user: member)
      medium = create(:post_medium, post: post)
      create(:comment, post: post)
      event = group_event(group: group, user: member)
      create(:event_participation, event: event)
      outside = create(:post, user: member)

      expect { destroy_group }.to have_enqueued_job(S3ObjectsDeleteJob).with([ medium.s3_key ])

      expect(response).to have_http_status(:no_content)
      expect(response.body).to be_empty
      expect(Group.exists?(group.id)).to be(false)
      expect([ Post.where(id: post.id).count, Comment.count, Event.count, EventParticipation.count ])
        .to eq([ 0, 0, 0, 0 ])
      expect(Post.exists?(outside.id)).to be(true)
    end

    it "消したグループは、1件を読むと 404 になる", openapi: false do
      destroy_group
      expect(response).to have_http_status(:no_content)

      get "/api/groups/#{group.id}"

      expect(response).to have_http_status(:not_found)
      expect(response.parsed_body["code"]).to eq("GROUP_NOT_FOUND")
    end

    it "もう一度消すと 404" do
      Prosopite.pause do
        destroy_group
        destroy_group
      end

      expect(response).to have_http_status(:not_found)
      expect(response.parsed_body.values_at("code", "message")).to eq([ "GROUP_NOT_FOUND", "このグループは見つかりません" ])
    end

    %w[member pending stranger other_owner].each do |role|
      it "#{role} には、ないグループと同じ 404 で、何も消えない", openapi: false do
        post = create(:post, group: group, user: member)
        actor = case role
        when "member" then member
        when "other_owner" then create(:group).owner
        else create(:user)
        end
        create(:group_membership, group: group, user: actor) if role == "other_owner"
        create(:group_membership, :pending, group: group, user: actor) if role == "pending"
        sign_in(actor)

        destroy_group

        expect(response).to have_http_status(:not_found)
        expect(response.parsed_body["code"]).to eq("GROUP_NOT_FOUND")
        expect([ Group.exists?(group.id), Post.exists?(post.id) ]).to eq([ true, true ])
      end
    end

    it "ないグループは 404 GROUP_NOT_FOUND", openapi: false do
      delete "/api/groups/0"

      expect(response).to have_http_status(:not_found)
      expect(response.parsed_body["code"]).to eq("GROUP_NOT_FOUND")
    end

    it "ログインしていなければ 401 で、何も消えない" do
      cookies.delete("access_token")

      destroy_group

      expect(response).to have_http_status(:unauthorized)
      expect(Group.exists?(group.id)).to be(true)
    end

    it "画面の人が違えば 409 で、何も消えない", openapi: false do
      destroy_group(headers: { "X-User-Id" => (owner.id + 1).to_s })

      expect(response).to have_http_status(:conflict)
      expect(response.parsed_body["code"]).to eq("USER_CHANGED")
      expect(Group.exists?(group.id)).to be(true)
    end
  end
end
