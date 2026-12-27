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

  it "画像は、行を消して、S3 のファイルを消す仕事を予約する" do
    post = create(:post, user: user)
    keys = [ 1, 2 ].map { |position| create(:post_medium, post: post, position: position).s3_key }

    expect { delete_post(post.id) }.to have_enqueued_job(S3ObjectsDeleteJob).with(match_array(keys))

    expect(PostMedium.count).to eq(0)
  end

  it "画像とコメントが両方付いた投稿を消すと、どちらも消える。ほかの投稿のものは残る" do
    post = create(:post, user: user)
    key = create(:post_medium, post: post, position: 1).s3_key
    create(:comment_like, comment: create(:comment, parent_comment: create(:comment, post: post)))
    create(:post_medium, position: 1)
    create(:comment)

    expect { delete_post(post.id) }.to have_enqueued_job(S3ObjectsDeleteJob).with([ key ])

    expect([ PostMedium.count, Comment.count, CommentLike.count ]).to eq([ 1, 1, 0 ])
  end

  it "他人の投稿は POST_NOT_FOUND で、消えない" do
    post = create(:post_medium).post
    create(:comment, post: post)

    expect { expect(post_error { delete_post(post.id) }).to eq("POST_NOT_FOUND") }
      .not_to have_enqueued_job(S3ObjectsDeleteJob)
    expect(Post.exists?(post.id)).to be(true)
    expect(Comment.count).to eq(1)
  end

  it "ない投稿は POST_NOT_FOUND" do
    expect(post_error { delete_post(0) }).to eq("POST_NOT_FOUND")
  end

  it "ハッシュタグの付いた投稿を消せる。hashtags の行は残る" do
    post = create(:post, user: user, content: "#読書")
    Post.transaction { HashtagRecorder.call(post: post, text: post.content) }

    expect { delete_post(post.id) }.to change(PostHashtag, :count).by(-1)
    expect(Hashtag.count).to eq(1)
  end

  it "申し込みのあるイベントの投稿を消すと、イベントと申し込みも消える" do
    event = create(:event, post: create(:post, user: user, post_type: "event"))
    create(:event_participation, event: event)
    create(:event_participation, :waiting, event: event)

    delete_post(event.post_id)

    expect([ Event.count, EventParticipation.count ]).to eq([ 0, 0 ])
  end
end
