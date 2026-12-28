require "rails_helper"

# フォローする（profile.md 7章）
RSpec.describe FollowCreator do
  let(:user) { create(:user) }
  let(:target) { create(:user) }

  def follow(to: target)
    described_class.call(user: user, target: to)
  end

  it "1件できて、true を返す" do
    expect(follow).to be(true)
    expect(Follow.pluck(:follower_id, :following_id)).to eq([ [ user.id, target.id ] ])
  end

  it "2回目は増えず、false を返す" do
    follow

    expect(follow).to be(false)
    expect(Follow.count).to eq(1)
  end

  it "自分自身はフォローできない（422）" do
    expect { follow(to: user) }.to raise_error(ApiError) { |error|
      expect(error.status).to eq(:unprocessable_content)
      expect(error.code).to eq("CANNOT_FOLLOW_SELF")
      expect(error.message).to eq("自分自身はフォローできません")
      expect(error.errors).to eq([])
    }
    expect(Follow.count).to eq(0)
  end

  it "相手が消えていたら 404" do
    gone = target
    User.where(id: gone.id).delete_all

    expect { follow(to: gone) }.to raise_error(ApiError) { |error| expect(error.code).to eq("USER_NOT_FOUND") }
  end
end

RSpec.describe "フォローから通知を作る" do
  include NotificationHelpers
  before { notification_people }

  def notify_follow
    FollowCreator.call(user: @actor, target: @recipient)
  end

  it "相手へ、した人と相手の ID による鍵を保存する" do
    expect(notify_follow).to be(true)
    expect(Notification.sole).to have_attributes(
      recipient_id: @recipient.id, actor_id: @actor.id, notification_type: "followed",
      post_id: nil, comment_id: nil, group_id: nil, subject_text: nil, excerpt: nil, read_at: nil,
      dedupe_key: "followed:#{@actor.id}:#{@recipient.id}"
    )
  end

  it "2回目・取り消し・押し直しでも通知1件で、押し直しのフォローも残る" do
    notify_follow
    original = Notification.sole.id
    expect(notify_follow).to be(false)
    FollowRemover.call(user: @actor, target: @recipient)
    expect(Notification.ids).to eq([ original ])
    expect(notify_follow).to be(true)
    expect(Follow.where(follower: @actor, following: @recipient).count).to eq(1)
    expect(Notification.ids).to eq([ original ])
  end

  it "自分へのフォローは断り、通知も作らない" do
    expect(post_error { FollowCreator.call(user: @actor, target: @actor) }).to eq("CANNOT_FOLLOW_SELF")
    expect(Notification.count).to eq(0)
  end

  it "別の人からのフォローは別の通知になる" do
    notify_follow
    FollowCreator.call(user: @other, target: @recipient)
    expect(Notification.pluck(:actor_id, :recipient_id)).to contain_exactly(
      [ @actor.id, @recipient.id ], [ @other.id, @recipient.id ]
    )
  end

  it "NotificationCreator.followed の失敗で、フォローも戻る" do
    expect(NotificationCreator).to receive(:followed).with(user: @recipient, actor: @actor).and_raise("通知の失敗")
    expect { notify_follow }.to raise_error(RuntimeError, "通知の失敗")
    expect(Follow.count).to eq(0)
    expect(Notification.count).to eq(0)
  end
end
