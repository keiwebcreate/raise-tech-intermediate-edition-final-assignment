require "rails_helper"

# コメントを消す（comment.md 4.4・7章）。書いた本人だけ
RSpec.describe CommentRemover do
  let(:user) { create(:user) }

  def remove(comment_id)
    described_class.call(user: user, comment_id: comment_id)
  end

  it "自分のコメントと、下の返信（ほかの人のものも）を消す" do
    top = create(:comment, user: user)
    reply = create(:comment, parent_comment: top)
    create(:comment, parent_comment: reply)

    expect { remove(top.id) }.to change(Comment, :count).by(-3)
  end

  it "他人のコメントは COMMENT_NOT_FOUND で、消えない" do
    comment = create(:comment)

    expect(post_error { remove(comment.id) }).to eq("COMMENT_NOT_FOUND")
    expect(Comment.exists?(comment.id)).to be(true)
  end

  it "投稿した人でも、他人のコメントは消せない" do
    comment = create(:comment, post: create(:post, user: user))

    expect(post_error { remove(comment.id) }).to eq("COMMENT_NOT_FOUND")
    expect(Comment.exists?(comment.id)).to be(true)
  end

  it "ないコメントは COMMENT_NOT_FOUND" do
    [ 0, 10**30 ].each do |id|
      expect(post_error { remove(id) }).to eq("COMMENT_NOT_FOUND")
    end
  end

  it "投稿が見られなくなっても、自分のコメントは消せる（comment.md 7.1 の5）" do
    comment = create(:comment, user: user)
    allow(Post).to receive(:visible_to).and_return(Post.none)

    expect { remove(comment.id) }.to change(Comment, :count).by(-1)
  end
end
