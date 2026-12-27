require "rails_helper"

# コメント・返信にいいねする（like.md 4.4・7章）
RSpec.describe CommentLikeCreator do
  let(:user) { create(:user) }
  let(:target) { create(:comment) }

  def like(comment_id = target.id)
    described_class.call(user: user, comment_id: comment_id)
  end

  it "1件できて、true を返す" do
    expect(like).to be(true)
    expect(CommentLike.pluck(:comment_id, :user_id)).to eq([ [ target.id, user.id ] ])
  end

  it "2回目は増えず、false を返す" do
    like

    expect(like).to be(false)
    expect(CommentLike.count).to eq(1)
  end

  it "返信と、自分のコメントにもいいねできる" do
    expect(like(create(:comment, parent_comment: target).id)).to be(true)
    expect(like(create(:comment, user: user).id)).to be(true)
  end

  it "ないコメントは COMMENT_NOT_FOUND" do
    expect(post_error { like(0) }).to eq("COMMENT_NOT_FOUND")
    expect(CommentLike.count).to eq(0)
  end

  it "投稿が見られなければ COMMENT_NOT_FOUND" do
    comment = target
    allow(Post).to receive(:visible_to).with(user).and_return(Post.none)

    expect(post_error { like(comment.id) }).to eq("COMMENT_NOT_FOUND")
    expect(CommentLike.count).to eq(0)
  end

  it "探したあとにコメントが消えたら COMMENT_NOT_FOUND（外部キーが見つける）" do
    found = target
    allow(CommentLike).to receive(:exists?) do
      Comment.where(id: found.id).delete_all
      false
    end

    expect(post_error { like(found.id) }).to eq("COMMENT_NOT_FOUND")
  end
end
