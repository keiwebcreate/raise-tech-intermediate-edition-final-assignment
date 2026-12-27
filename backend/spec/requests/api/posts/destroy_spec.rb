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
