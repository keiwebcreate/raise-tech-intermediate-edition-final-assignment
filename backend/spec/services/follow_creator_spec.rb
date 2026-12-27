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
