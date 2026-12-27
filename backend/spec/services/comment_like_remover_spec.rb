require "rails_helper"

# コメントのいいねを取り消す（like.md 4.4・7章）
RSpec.describe CommentLikeRemover do
  let(:user) { create(:user) }
  let(:target) { create(:comment) }

  def unlike(comment_id = target.id)
    described_class.call(user: user, comment_id: comment_id)
  end

  it "自分のいいねだけを消す" do
    create(:comment_like, comment: target, user: user)
    create(:comment_like, comment: target)

    unlike

    expect(CommentLike.count).to eq(1)
    expect(CommentLike.exists?(user_id: user.id)).to be(false)
  end

  it "いいねしていなくても何もしないで終わる" do
    create(:comment_like, comment: target)

    expect { unlike }.not_to change(CommentLike, :count)
  end

  it "ないコメント・見られないコメントは COMMENT_NOT_FOUND" do
    expect(post_error { unlike(0) }).to eq("COMMENT_NOT_FOUND")

    create(:comment_like, comment: target, user: user)
    allow(Post).to receive(:visible_to).with(user).and_return(Post.none)
    expect(post_error { unlike }).to eq("COMMENT_NOT_FOUND")
    expect(CommentLike.count).to eq(1)
  end
end
