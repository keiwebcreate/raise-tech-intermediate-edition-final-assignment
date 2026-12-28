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

RSpec.describe "投稿のいいねから通知を作る" do
  include NotificationHelpers
  before { notification_people }
  let(:post) { notification_post }

  def notify_like(by: @actor, to: post)
    PostLikeCreator.call(user: by, post_id: to.id)
  end

  it "投稿した人へ、した人・投稿・重なり防止の鍵を保存する" do
    expect(notify_like).to be(true)
    expect(Notification.sole).to have_attributes(
      recipient_id: @recipient.id, actor_id: @actor.id, notification_type: "post_liked", post_id: post.id,
      comment_id: nil, group_id: nil, subject_text: nil, excerpt: nil, read_at: nil,
      dedupe_key: "post_liked:#{@actor.id}:#{post.id}"
    )
  end

  it "自分の投稿へのいいねはでき、通知は作らない" do
    expect(notify_like(by: @recipient)).to be(true)
    expect(Notification.count).to eq(0)
  end

  it "2回目・取り消し・押し直しでも元の通知1件だけで、押し直しのいいねも残る" do
    notify_like
    original = Notification.sole.id
    expect(notify_like).to be(false)
    PostLikeRemover.call(user: @actor, post_id: post.id)
    expect(Notification.ids).to eq([ original ])
    expect(notify_like).to be(true)
    expect(PostLike.where(post: post, user: @actor).count).to eq(1)
    expect(Notification.ids).to eq([ original ])
  end

  it "別の人・別の投稿のいいねは、それぞれ別の通知" do
    notify_like
    notify_like(by: @other)
    another = create(:post, id: 202_002, user: @recipient)
    notify_like(to: another)
    expect(Notification.pluck(:dedupe_key)).to contain_exactly(
      "post_liked:#{@actor.id}:#{post.id}", "post_liked:#{@other.id}:#{post.id}",
      "post_liked:#{@actor.id}:#{another.id}"
    )
  end

  it "NotificationCreator.post_liked の失敗で、いいねも戻る" do
    target = post
    expect(NotificationCreator).to receive(:post_liked).with(post: target, actor: @actor).and_raise("通知の失敗")
    expect { notify_like }.to raise_error(RuntimeError, "通知の失敗")
    expect(PostLike.count).to eq(0)
    expect(Notification.count).to eq(0)
  end

  it "グループ外では、通知相手の visible_to を追加で読まない" do
    target = post
    expect(Post).to receive(:visible_to).with(@actor).once.and_call_original
    expect(Post).not_to receive(:visible_to).with(@recipient)
    notify_like(to: target)
    expect(Notification.sole.recipient_id).to eq(@recipient.id)
  end
end
