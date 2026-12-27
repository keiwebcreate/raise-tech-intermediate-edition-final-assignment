require "rails_helper"

# 投稿を消す（post.md 4.5・7.2）。本人だけ（グループの管理者の削除は、グループを作るときに足す）
RSpec.describe PostDeletionService do
  let(:user) { create(:user) }

  def delete_post(post_id)
    PostDeletionService.call(user: user, post_id: post_id)
  end

  it "自分の投稿を消す。付いた本は残る" do
    book = create(:book)
    post = create(:post, user: user, book: book)

    expect { delete_post(post.id) }.to change(Post, :count).by(-1)
    expect(Book.exists?(book.id)).to be(true)
  end

  it "いいねの付いた投稿を消すと、いいねも消える" do
    post = create(:post, user: user)
    create(:post_like, post: post)

    expect { delete_post(post.id) }.to change(PostLike, :count).by(-1)
  end

  it "30段の返信が付いた投稿を消せる（連鎖削除の15段を超える）" do
    post = create(:post, user: user)
    last = create(:comment, post: post)
    30.times { last = create(:comment, parent_comment: last) }

    expect { delete_post(post.id) }.to change(Comment, :count).by(-31)
    expect(Post.exists?(post.id)).to be(false)
  end

  it "他人の投稿は POST_NOT_FOUND で、消えない" do
    post = create(:post)
    create(:comment, post: post)

    expect(post_error { delete_post(post.id) }).to eq("POST_NOT_FOUND")
    expect(Post.exists?(post.id)).to be(true)
    expect(Comment.count).to eq(1)
  end

  it "ない投稿は POST_NOT_FOUND" do
    expect(post_error { delete_post(0) }).to eq("POST_NOT_FOUND")
  end
end
