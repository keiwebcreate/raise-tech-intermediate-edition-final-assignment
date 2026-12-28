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

RSpec.describe "コメントのいいねから通知を作る" do
  include NotificationHelpers
  before { notification_people }
  let(:post) { create(:post, id: 202_001, user: @other) }
  let(:comment) { notification_comment(post: post) }

  def notify_comment_like(by: @actor, to: comment)
    CommentLikeCreator.call(user: by, comment_id: to.id)
  end

  it "コメントを書いた人へ、投稿とコメントの両方の ID を保存する" do
    expect(notify_comment_like).to be(true)
    expect(Notification.sole).to have_attributes(
      recipient_id: @recipient.id, actor_id: @actor.id, notification_type: "comment_liked",
      post_id: post.id, comment_id: comment.id, group_id: nil, subject_text: nil, excerpt: nil, read_at: nil,
      dedupe_key: "comment_liked:#{@actor.id}:#{comment.id}"
    )
  end

  it "自分のコメントへのいいねでは通知を作らない" do
    expect(notify_comment_like(by: @recipient)).to be(true)
    expect(Notification.count).to eq(0)
  end

  it "返信へのいいねも、その返信を書いた人に届く" do
    reply = create(:comment, id: 303_002, parent_comment: comment, user: @other)
    notify_comment_like(to: reply)
    expect(Notification.sole).to have_attributes(recipient_id: @other.id, comment_id: reply.id, post_id: post.id)
  end

  it "2回目・取り消し・押し直しでも通知1件で、押し直しのいいねも残る" do
    notify_comment_like
    original = Notification.sole.id
    expect(notify_comment_like).to be(false)
    CommentLikeRemover.call(user: @actor, comment_id: comment.id)
    expect(Notification.ids).to eq([ original ])
    expect(notify_comment_like).to be(true)
    expect(CommentLike.where(comment: comment, user: @actor).count).to eq(1)
    expect(Notification.ids).to eq([ original ])
  end

  it "NotificationCreator.comment_liked の失敗で、いいねも戻る" do
    target = comment
    expect(NotificationCreator).to receive(:comment_liked).with(comment: target, actor: @actor).and_raise("通知の失敗")
    expect { notify_comment_like }.to raise_error(RuntimeError, "通知の失敗")
    expect(CommentLike.count).to eq(0)
    expect(Notification.count).to eq(0)
  end

  it "グループ外では、通知相手の visible_to の SQL は増えない" do
    target = comment
    allow(Post).to receive(:visible_to).and_call_original
    expect(Post).not_to receive(:visible_to).with(@recipient)
    notify_comment_like(to: target)
    expect(Notification.sole.recipient_id).to eq(@recipient.id)
  end

  it "投稿の共有ロックを、いいねの INSERT より先に取る" do
    target = comment
    queries = recorded_sql { notify_comment_like(to: target) }
    shared = queries.index { |sql| sql.match?(/FROM `posts`.*FOR SHARE/i) }
    insert = queries.index { |sql| sql.match?(/INSERT INTO `comment_likes`/) }
    expect([ shared, insert ]).to all(be_present)
    expect(shared).to be < insert
  end

  it "探したあとに投稿がなくなったら COMMENT_NOT_FOUND" do
    target = comment
    allow(Comment).to receive(:visible_to).with(@actor).and_wrap_original do |original, *args|
      scope = original.call(*args)
      allow(scope).to receive(:find_by).and_return(target)
      Post.where(id: post.id).delete_all
      scope
    end
    expect(post_error { notify_comment_like(to: target) }).to eq("COMMENT_NOT_FOUND")
    expect(Notification.count).to eq(0)
  end
end
