require "rails_helper"

# フォローをやめる（profile.md 7章）
RSpec.describe FollowRemover do
  let(:user) { create(:user) }
  let(:target) { create(:user) }

  def unfollow
    described_class.call(user: user, target: target)
  end

  it "自分から相手へのフォローを消す" do
    create(:follow, follower: user, following: target)

    expect { unfollow }.to change(Follow, :count).by(-1)
  end

  it "フォローしていなくても失敗しない" do
    expect { unfollow }.not_to raise_error
  end

  it "ほかの人のフォローと、逆向きのフォローは残る" do
    create(:follow, follower: user, following: target)
    others = create(:follow, following: target)
    reverse = create(:follow, follower: target, following: user)

    unfollow

    expect(Follow.all).to contain_exactly(others, reverse)
  end
end
