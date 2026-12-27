require "rails_helper"

# comment_likes の表が、DB の側で決まりを守ることを確かめる（database-design.md 3.13・4章）
RSpec.describe "コメントのいいねの表の決まり" do
  let(:comment_likes) { Class.new(ActiveRecord::Base) { self.table_name = "comment_likes" } }
  let(:target) { create(:comment) }
  let(:user) { create(:user) }

  def insert_like(to: target, by: user)
    comment_likes.insert!({ comment_id: to.id, user_id: by.id, created_at: Time.current })
  end

  it "同じ組は2回入らない" do
    insert_like

    expect { insert_like }.to raise_error(ActiveRecord::RecordNotUnique)
  end

  it "同じ人が別のコメントには入る" do
    insert_like

    expect { insert_like(to: create(:comment)) }.to change(comment_likes, :count).by(1)
  end

  it "コメントを消すと行が消える" do
    insert_like

    expect { Comment.where(id: target.id).delete_all }.to change(comment_likes, :count).by(-1)
  end

  it "利用者を消すと行が消える" do
    insert_like

    expect { User.where(id: user.id).delete_all }.to change(comment_likes, :count).by(-1)
  end

  it "一覧・数・同じ組の確かめ・利用者の削除に使う索引がある" do
    columns = ActiveRecord::Base.connection.indexes(:comment_likes).map(&:columns)

    expect(columns).to contain_exactly(%w[comment_id user_id], %w[comment_id id], %w[user_id])
  end
end
