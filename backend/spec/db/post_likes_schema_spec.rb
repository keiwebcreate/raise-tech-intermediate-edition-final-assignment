require "rails_helper"

# post_likes の表が、DB の側で決まりを守ることを確かめる（database-design.md 3.14・4章）。
# モデルを通らない insert! で入れて、DB が断ることを見る。
RSpec.describe "投稿のいいねの表の決まり" do
  let(:post_likes) { Class.new(ActiveRecord::Base) { self.table_name = "post_likes" } }
  let(:target) { create(:post) }
  let(:user) { create(:user) }

  def insert_like(to: target, by: user)
    post_likes.insert!({ post_id: to.id, user_id: by.id, created_at: Time.current })
  end

  it "同じ組は2回入らない" do
    insert_like

    expect { insert_like }.to raise_error(ActiveRecord::RecordNotUnique)
  end

  it "同じ人が別の投稿には入る" do
    insert_like

    expect { insert_like(to: create(:post)) }.to change(post_likes, :count).by(1)
  end

  it "投稿を消すと行が消える" do
    insert_like

    expect { Post.where(id: target.id).delete_all }.to change(post_likes, :count).by(-1)
  end

  it "利用者を消すと行が消える" do
    insert_like

    expect { User.where(id: user.id).delete_all }.to change(post_likes, :count).by(-1)
  end

  it "一覧・数・同じ組の確かめ・利用者の削除に使う索引がある" do
    columns = ActiveRecord::Base.connection.indexes(:post_likes).map(&:columns)

    expect(columns).to contain_exactly(%w[post_id user_id], %w[post_id id], %w[user_id])
  end
end
