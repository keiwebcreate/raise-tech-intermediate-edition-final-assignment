require "rails_helper"

# comments の表が、DB の側で決まりを守ることを確かめる（database-design.md 3.12・4章・7章）。
# モデルを通らない insert! で入れて、DB が断ることを見る。
RSpec.describe "コメントの表の決まり" do
  it "送り直しの番号は32文字で、NULL を許す" do
    column = Comment.columns_hash.fetch("request_key")
    expect([ column.type, column.limit, column.null ]).to eq([ :string, 32, true ])
  end

  it "利用者・投稿・番号の組は、DB でも重ならない" do
    index = ActiveRecord::Base.connection.indexes(:comments)
      .find { |item| item.columns == %w[user_id post_id request_key] }
    expect(index&.unique).to be(true)
    insert_comment(request_key: "a" * 32)
    expect { insert_comment(request_key: "a" * 32) }.to raise_error(ActiveRecord::RecordNotUnique)
    expect { insert_comment(by: create(:user), request_key: "a" * 32) }.to change(comments, :count).by(1)
    expect { insert_comment(post: create(:post), request_key: "a" * 32) }.to change(comments, :count).by(1)
  end

  it "番号が NULL のコメントは、同じ人・同じ投稿でも何件も入る" do
    expect { 2.times { insert_comment(request_key: nil) } }.to change(comments, :count).by(2)
  end

  let(:comments) { Class.new(ActiveRecord::Base) { self.table_name = "comments" } }
  let(:target) { create(:post) }
  let(:user) { create(:user) }

  def insert_comment(parent_id: nil, root_id: nil, post: target, by: user, **attributes)
    comments.insert!({ post_id: post.id, user_id: by.id, parent_comment_id: parent_id, root_comment_id: root_id,
                       content: "本文", created_at: Time.current, **attributes })
    comments.maximum(:id)
  end

  it "返信先と一番上のコメントは、両方あるか両方ないか" do
    top = insert_comment

    expect { insert_comment(parent_id: top) }
      .to raise_error(ActiveRecord::StatementInvalid, /comments_parent_and_root/)
    expect { insert_comment(root_id: top) }
      .to raise_error(ActiveRecord::StatementInvalid, /comments_parent_and_root/)
    expect { insert_comment(parent_id: top, root_id: top) }.to change(comments, :count).by(1)
  end

  it "投稿を消すと行が消える" do
    insert_comment

    expect { Post.where(id: target.id).delete_all }.to change(comments, :count).by(-1)
  end

  it "利用者を消すと行が消える" do
    insert_comment

    expect { User.where(id: user.id).delete_all }.to change(comments, :count).by(-1)
  end

  it "返信先を消すと、返信も消える" do
    top = insert_comment
    insert_comment(parent_id: top, root_id: top)

    expect { comments.where(id: top).delete_all }.to change(comments, :count).by(-2)
  end

  it "一覧・返信の数・利用者の削除に使う索引がある" do
    columns = ActiveRecord::Base.connection.indexes(:comments).map(&:columns)

    expect(columns).to contain_exactly(%w[post_id parent_comment_id created_at id], %w[root_comment_id created_at id],
                                       %w[parent_comment_id], %w[user_id], %w[user_id post_id request_key])
  end
end
