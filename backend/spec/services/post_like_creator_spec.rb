require "rails_helper"

# 投稿にいいねする（like.md 4.1・7章）
RSpec.describe PostLikeCreator do
  let(:user) { create(:user) }
  let(:target) { create(:post) }

  def like(post_id = target.id)
    described_class.call(user: user, post_id: post_id)
  end

  it "1件できて、true を返す" do
    expect(like).to be(true)
    expect(PostLike.pluck(:post_id, :user_id)).to eq([ [ target.id, user.id ] ])
  end

  it "2回目は増えず、false を返す" do
    like

    expect(like).to be(false)
    expect(PostLike.count).to eq(1)
  end

  it "自分の投稿にもいいねできる" do
    expect(like(create(:post, user: user).id)).to be(true)
  end

  it "ない投稿は POST_NOT_FOUND" do
    expect(post_error { like(0) }).to eq("POST_NOT_FOUND")
    expect(PostLike.count).to eq(0)
  end

  it "探したあとに投稿が消えたら POST_NOT_FOUND" do
    gone = target
    # 探すところは通して、そのあとで投稿を消す
    allow(PostLike).to receive(:exists?).and_wrap_original do |original, *args|
      Post.where(id: gone.id).delete_all
      original.call(*args)
    end

    expect(post_error { like(gone.id) }).to eq("POST_NOT_FOUND")
    expect(PostLike.count).to eq(0)
  end

  it "見せる相手（Post.visible_to）を通して探す" do
    expect(Post).to receive(:visible_to).with(user).and_call_original

    like
  end
end
