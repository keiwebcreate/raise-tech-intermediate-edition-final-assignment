require "rails_helper"

# コメントと下の返信を、id の大きい順に消す（database-design.md 7.3）。
# MySQL の連鎖削除は15段までなので、深い返信で確かめる
RSpec.describe CommentTreeDeleter do
  let(:target) { create(:post) }

  # 一番上のコメントから、depth 段の返信を1本につなげる。[ 一番上, 1段目, 2段目, … ]
  def chain(depth, post: target)
    top = create(:comment, post: post)
    (1..depth).inject([ top ]) { |list, _| list << create(:comment, parent_comment: list.last) }
  end

  def ids
    Comment.order(:id).ids
  end

  it "30段の返信を、一番上から消せる" do
    list = chain(30)

    described_class.delete(list.first)

    expect(ids).to be_empty
  end

  it "30段の返信を、途中から消せる。上と横の返信は残る" do
    list = chain(30)
    side = create(:comment, parent_comment: list[9])
    under_side = create(:comment, parent_comment: side)

    described_class.delete(list[10])

    expect(ids).to eq(list.first(10).map(&:id) + [ side.id, under_side.id ])
  end

  it "ほかの人の返信も、いいねも消える" do
    list = chain(2)
    list.each { |comment| create(:comment_like, comment: comment) }

    described_class.delete(list.first)

    expect(CommentLike.count).to eq(0)
  end

  it "ほかのコメントと、ほかの投稿のコメントは残る" do
    list = chain(2)
    neighbor = chain(1)
    elsewhere = chain(1, post: create(:post))

    described_class.delete(list.first)

    expect(ids).to eq((neighbor + elsewhere).map(&:id))
  end

  it "投稿のコメントをすべて消す（16段以上）。ほかの投稿のコメントは残る" do
    chain(30)
    chain(16)
    elsewhere = chain(1, post: create(:post))

    described_class.delete_all_of([ target.id ])

    expect(ids).to eq(elsewhere.map(&:id))
  end

  it "消すのは、id の大きい順の DELETE 1回" do
    list = chain(3)
    sql = []
    counter = ->(*, payload) { sql << payload[:sql] if payload[:sql].start_with?("DELETE") }

    ActiveSupport::Notifications.subscribed(counter, "sql.active_record") { described_class.delete(list.first) }

    expect(sql.size).to eq(1)
    expect(sql.first).to match(/\ADELETE FROM `comments` WHERE `comments`\.`id` IN \(.+\) ORDER BY `comments`\.`id` DESC\z/)
  end
end
