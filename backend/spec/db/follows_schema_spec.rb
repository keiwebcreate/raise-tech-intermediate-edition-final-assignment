require "rails_helper"

# follows の表が、DB の側で決まりを守ることを確かめる（database-design.md 3.3・4章）。
# モデルを通らない insert! で入れて、DB が断ることを見る。
RSpec.describe "フォローの表の決まり" do
  let(:follows) { Class.new(ActiveRecord::Base) { self.table_name = "follows" } }
  let(:follower) { create(:user) }
  let(:following) { create(:user) }

  def insert_follow(from: follower, to: following)
    follows.insert!({ follower_id: from.id, following_id: to.id, created_at: Time.current })
  end

  it "同じ組は2回入らない" do
    insert_follow

    expect { insert_follow }.to raise_error(ActiveRecord::RecordNotUnique)
  end

  it "逆向き（フォローバック）は入る" do
    insert_follow

    expect { insert_follow(from: following, to: follower) }.to change(follows, :count).by(1)
  end

  it "自分自身は DB が断る" do
    expect { insert_follow(to: follower) }.to raise_error(ActiveRecord::StatementInvalid, /follows_not_self/)
  end

  it "する人を消すと行が消える" do
    insert_follow

    expect { User.where(id: follower.id).delete_all }.to change(follows, :count).by(-1)
  end

  it "される人を消すと行が消える" do
    insert_follow

    expect { User.where(id: following.id).delete_all }.to change(follows, :count).by(-1)
  end

  it "一覧と同じ組の確かめに使う索引がある" do
    columns = ActiveRecord::Base.connection.indexes(:follows).map(&:columns)

    expect(columns).to contain_exactly(%w[follower_id following_id], %w[follower_id id], %w[following_id id])
  end
end
