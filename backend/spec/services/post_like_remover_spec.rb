require "rails_helper"

# 投稿のいいねを取り消す（like.md 4.1・7章）
RSpec.describe PostLikeRemover do
  let(:user) { create(:user) }
  let(:target) { create(:post) }

  def unlike(post_id = target.id)
    described_class.call(user: user, post_id: post_id)
  end

  it "自分のいいねだけを消す" do
    create(:post_like, post: target, user: user)
    other = create(:post_like, post: target)
    another_post = create(:post_like, user: user)

    unlike

    expect(PostLike.pluck(:id)).to contain_exactly(other.id, another_post.id)
  end

  it "いいねしていなくても失敗しない" do
    expect { unlike }.not_to raise_error
  end

  it "ない投稿は POST_NOT_FOUND" do
    expect(post_error { unlike(0) }).to eq("POST_NOT_FOUND")
  end

  it "見せる相手（Post.visible_to）を通して探し、見えない投稿のいいねは外せない" do
    create(:post_like, post: target, user: user)
    expect(Post).to receive(:visible_to).with(user).and_return(Post.none)

    expect(post_error { unlike }).to eq("POST_NOT_FOUND")
    expect(PostLike.count).to eq(1)
  end
end
