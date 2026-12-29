require "rails_helper"

RSpec.describe "リポストの表（#112 受け渡し1）" do
  let(:rows) { Class.new(ActiveRecord::Base) { self.table_name = "reposts" } }
  let(:target) { create(:post) }
  let(:actor) { create(:user) }

  def insert_row(**attributes)
    rows.insert!({ post_id: target.id, user_id: actor.id, created_at: Time.current }.merge(attributes))
  end

  it "同じ投稿と人は一意で、別の投稿・別の人は残る" do
    insert_row
    insert_row(post_id: create(:post).id)
    insert_row(user_id: create(:user).id)
    expect { insert_row }.to raise_error(ActiveRecord::RecordNotUnique)
    expect(rows.count).to eq(3)
  end

  %i[post_id user_id created_at].each do |column|
    it "#{column} は NULL 不可" do
      expect { insert_row(**{ column => nil }) }.to raise_error(ActiveRecord::NotNullViolation)
      expect(rows.count).to eq(0)
    end
  end

  %i[post_id user_id].each do |column|
    it "#{column} は存在しない親を断る" do
      expect { insert_row(**{ column => 0 }) }.to raise_error(ActiveRecord::InvalidForeignKey)
      expect(rows.count).to eq(0)
    end
  end

  it "投稿の連鎖削除でその投稿の行だけ消える" do
    insert_row
    kept = create(:repost, user: actor)
    Post.where(id: target.id).delete_all
    expect(rows.ids).to eq([ kept.id ])
  end

  it "人の連鎖削除でその人の行だけ消える" do
    insert_row
    kept = create(:repost, post: target)
    User.where(id: actor.id).delete_all
    expect(rows.ids).to eq([ kept.id ])
  end

  it "索引は指定の4つちょうどで、投稿と人だけが一意" do
    indexes = ActiveRecord::Base.connection.indexes(:reposts)
    expect(indexes.map { |index| [ index.columns, index.unique ] }).to contain_exactly(
      [ %w[post_id user_id], true ], [ %w[post_id id], false ],
      [ %w[created_at id], false ], [ %w[user_id created_at id], false ]
    )
  end

  it "created_at は datetime(6) で updated_at はなく、Post に関連は足さない" do
    columns = rows.columns.index_by(&:name)
    expect(columns.keys).to contain_exactly("id", "post_id", "user_id", "created_at")
    expect(columns.fetch("created_at")).to have_attributes(type: :datetime, precision: 6, null: false)
    expect(Post.reflect_on_association(:reposts)).to be_nil
  end
end
