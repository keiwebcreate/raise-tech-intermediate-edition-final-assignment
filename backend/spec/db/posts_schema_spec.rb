require "rails_helper"

# posts の表が、DB の側で決まりを守ることを確かめる（database-design.md 3.6・4章）。
# モデルの確かめ（validates）を通らない insert! で入れて、DB が断ることを見る。
RSpec.describe "投稿の表の決まり" do
  let(:posts) { Class.new(ActiveRecord::Base) { self.table_name = "posts" } }

  def insert_post(user: create(:user), **attributes)
    posts.insert!({ user_id: user.id, post_type: "normal", content: "本文" }.merge(attributes))
    posts.order(:id).last
  end

  it "post_type は normal・event・article だけ" do
    expect { insert_post(post_type: "video") }.to raise_error(ActiveRecord::StatementInvalid, /posts_post_type/)
  end

  it "記事は本文を持てない" do
    expect { insert_post(post_type: "article", content: "本文") }
      .to raise_error(ActiveRecord::StatementInvalid, /posts_content_by_type/)
  end

  it "記事でない投稿は本文が必要" do
    expect { insert_post(post_type: "normal", content: nil) }
      .to raise_error(ActiveRecord::StatementInvalid, /posts_content_by_type/)
  end

  it "記事は本文なしで入る" do
    expect { insert_post(post_type: "article", content: nil) }.to change(posts, :count).by(1)
  end

  it "利用者を消すと投稿も消える" do
    user = create(:user)
    insert_post(user: user)

    expect { User.where(id: user.id).delete_all }.to change(posts, :count).by(-1)
  end

  it "投稿に付いた本は消せない" do
    book = create(:book)
    insert_post(book_id: book.id)

    expect { Book.where(id: book.id).delete_all }.to raise_error(ActiveRecord::InvalidForeignKey)
  end

  it "一覧に使う索引がある" do
    columns = ActiveRecord::Base.connection.indexes(:posts).map(&:columns)

    expect(columns).to contain_exactly(%w[created_at id], %w[user_id created_at id], %w[book_id created_at id])
  end
end
