require "rails_helper"

# 投稿を消す（post.md 4.5・7.2）。本人と、グループの中の投稿ならそのグループの管理者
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

# グループの管理者が、ほかの人の投稿を消す（GR-08。要件 6.1 #12・post.md 4.5）
RSpec.describe PostDeletionService, "グループの管理者" do
  include GroupPostsHelpers
  let(:owner) { create(:user) }
  let(:author) { create(:user) }

  def delete_as(user, post_id)
    PostDeletionService.call(user: user, post_id: post_id)
  end

  def group_for(policy)
    create(:group, join_policy: policy, owner: owner).tap do |group|
      create(:group_membership, group: group, user: author)
    end
  end

  %w[open approval].each do |policy|
    it "#{policy}：ほかの人のふつうの投稿を消せる。コメントと画像も消え、画像を消す仕事を予約する" do
      post = create(:post, group: group_for(policy), user: author)
      key = create(:post_medium, post: post).s3_key
      create(:comment, parent_comment: create(:comment, post: post))

      expect { delete_as(owner, post.id) }.to have_enqueued_job(S3ObjectsDeleteJob).with([ key ])

      expect([ Post.exists?(post.id), Comment.count, PostMedium.count ]).to eq([ false, 0, 0 ])
    end
  end

  it "ほかの人のイベントの投稿を消すと、イベントと申し込みも消える" do
    event = group_event(group: group_for("approval"), user: author)
    create(:event_participation, event: event)

    delete_as(owner, event.post_id)

    expect([ Post.exists?(event.post_id), Event.count, EventParticipation.count ]).to eq([ false, 0, 0 ])
  end

  it "抜けた人の投稿も消せる" do
    group = group_for("approval")
    post = create(:post, group: group, user: author)
    GroupMembership.where(group_id: group.id, user_id: author.id).delete_all

    delete_as(owner, post.id)

    expect(Post.exists?(post.id)).to be(false)
  end

  %w[member other_owner stranger].each do |role|
    it "#{role} は、ほかの人のグループの投稿を消せない（POST_NOT_FOUND）" do
      group = group_for("open")
      post = create(:post, group: group, user: author)
      actor = role == "other_owner" ? create(:group).owner : create(:user)
      create(:group_membership, group: group, user: actor) if %w[member other_owner].include?(role)

      expect { expect(post_error { delete_as(actor, post.id) }).to eq("POST_NOT_FOUND") }
        .not_to have_enqueued_job(S3ObjectsDeleteJob)

      expect(Post.exists?(post.id)).to be(true)
    end
  end

  it "管理者でも、グループの外の投稿は消せない" do
    group_for("open")
    post = create(:post, user: author)

    expect(post_error { delete_as(owner, post.id) }).to eq("POST_NOT_FOUND")
    expect(Post.exists?(post.id)).to be(true)
  end

  it "消すのは指した投稿だけで、同じグループのほかの投稿は残る" do
    group = group_for("open")
    target = create(:post, group: group, user: author)
    other = create(:post, group: group, user: author)

    delete_as(owner, target.id)

    expect(Post.exists?(other.id)).to be(true)
  end

  # ロックの前に普通の読み取りが走ると、ロックを待つ間に足された画像を見落とす
  { "本人" => :author, "管理者" => :owner }.each do |label, who|
    it "#{label}が消すとき、最初の読み取りは、id だけで投稿の行を排他ロックする" do
      post = create(:post, group: group_for("open"), user: author)
      actor = public_send(who)

      queries = recorded_sql { delete_as(actor, post.id) }

      first = queries.grep(/\ASELECT/).first
      expect(first).to match(/FROM `posts`.*FOR UPDATE/)
      expect(first).not_to match(/`groups`|user_id|EXISTS/)
    end
  end
end
