require "rails_helper"

# hashtags・post_hashtags の表が、DB の側で決まりを守ることを確かめる（database-design.md 3.18・3.19・4章）。
# モデルを通らない insert! で入れて、DB が断ることを見る。
RSpec.describe "ハッシュタグの表の決まり" do
  let(:hashtags) { Class.new(ActiveRecord::Base) { self.table_name = "hashtags" } }
  let(:post_hashtags) { Class.new(ActiveRecord::Base) { self.table_name = "post_hashtags" } }
  let(:target) { create(:post) }

  def insert_hashtag(name)
    hashtags.insert!({ name: name, last_used_at: Time.current, created_at: Time.current })
    hashtags.order(:id).last
  end

  def insert_link(hashtag, post: target)
    post_hashtags.insert!({ post_id: post.id, hashtag_id: hashtag.id, created_at: Time.current })
  end

  it "同じ名前は2回入らない" do
    insert_hashtag("読書")

    expect { insert_hashtag("読書") }.to raise_error(ActiveRecord::RecordNotUnique)
  end

  it "「は」と「ば」は別の行" do
    insert_hashtag("はは")

    expect { insert_hashtag("ばば") }.to change(hashtags, :count).by(1)
  end

  it "同じ組は2回入らない" do
    tag = insert_hashtag("読書")
    insert_link(tag)

    expect { insert_link(tag) }.to raise_error(ActiveRecord::RecordNotUnique)
  end

  it "投稿を消すと post_hashtags だけ消え、hashtags の行は残る" do
    insert_link(insert_hashtag("読書"))

    expect { Post.where(id: target.id).delete_all }.to change(post_hashtags, :count).by(-1)
    expect(hashtags.count).to eq(1)
  end

  it "使われているハッシュタグは DB が消させない" do
    tag = insert_hashtag("読書")
    insert_link(tag)

    expect { hashtags.where(id: tag.id).delete_all }.to raise_error(ActiveRecord::InvalidForeignKey)
  end

  it "一意の確かめ・記録し直し・一覧に使う索引がある" do
    connection = ActiveRecord::Base.connection

    expect(connection.indexes(:hashtags).map(&:columns)).to contain_exactly(%w[name])
    expect(connection.indexes(:post_hashtags).map(&:columns))
      .to contain_exactly(%w[post_id hashtag_id], %w[hashtag_id post_id])
  end
end
