require "rails_helper"

# posts の表が、DB の側で決まりを守ることを確かめる（database-design.md 3.6・4章）。
# モデルの確かめ（validates）を通らない insert! で入れて、DB が断ることを見る。
RSpec.describe "投稿の表の決まり" do
  it "送り直しの番号は32文字で、NULL を許す" do
    column = Post.columns_hash.fetch("request_key")
    expect([ column.type, column.limit, column.null ]).to eq([ :string, 32, true ])
  end

  it "利用者と送り直しの番号の組は、DB でも重ならない" do
    index = ActiveRecord::Base.connection.indexes(:posts).find { |item| item.columns == %w[user_id request_key] }
    expect(index&.unique).to be(true)
    user = create(:user)
    insert_post(user: user, request_key: "a" * 32)
    expect { insert_post(user: user, request_key: "a" * 32) }.to raise_error(ActiveRecord::RecordNotUnique)
    expect { insert_post(request_key: "a" * 32) }.to change(posts, :count).by(1)
  end

  it "番号が NULL の投稿は、同じ人でも何件も入る" do
    user = create(:user)
    expect { 2.times { insert_post(user: user, request_key: nil) } }.to change(posts, :count).by(2)
  end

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

    expect(columns).to contain_exactly(%w[group_id created_at id], %w[user_id created_at id], %w[book_id created_at id],
                                       %w[user_id request_key])
  end

  it "グループの列は bigint で NULL を許す" do
    column = Post.columns_hash.fetch("group_id")
    expect([ column.type, column.limit, column.null ]).to eq([ :integer, 8, true ])
  end

  it "グループの外部キーは連鎖削除で、ない番号は入らない" do
    key = ActiveRecord::Base.connection.foreign_keys(:posts).find { |item| item.column == "group_id" }
    expect(key).to be_present
    expect([ key.to_table, key.on_delete ]).to eq([ "groups", :cascade ])
    expect { insert_post(group_id: 0) }.to raise_error(ActiveRecord::InvalidForeignKey)
  end

  it "グループを DB で消すと中の投稿とイベントは消え、外の投稿は残る" do
    group = create(:group)
    inside = create(:post, group: group)
    event = create(:event, post: create(:post, group: group, post_type: "event"))
    outside = create(:post)

    Group.where(id: group.id).delete_all

    expect(Post.where(id: [ inside.id, event.post_id ])).to be_empty
    expect(Event.exists?(event.id)).to be(false)
    expect(Post.exists?(outside.id)).to be(true)
  end
end
