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

  describe "その人のコメントを、下の返信ごと消す（delete_all_by。退会）" do
    let(:leaver) { create(:user, id: 880_001) }

    # parent の下に、ほかの人の返信を depth 段つなげる
    def replies_under(parent, depth)
      (1..depth).inject([ parent ]) { |list, _| list << create(:comment, parent_comment: list.last) }.drop(1)
    end

    def queries_of
      queries = []
      listener = ->(*, payload) { queries << payload[:sql] unless payload[:name] == "SCHEMA" || payload[:cached] }
      ActiveRecord::Base.uncached do
        ActiveSupport::Notifications.subscribed(listener, "sql.active_record") { yield }
      end
      queries
    end

    it "自分のコメントの下の20段の返信を消し、返信先ととなりの返信は残る" do
      top = create(:comment, post: target)
      mine = create(:comment, parent_comment: top, user: leaver)
      deep = replies_under(mine, 20)
      create(:comment_like, comment: deep.last)
      sibling = create(:comment, parent_comment: top)
      under_sibling = create(:comment, parent_comment: sibling)

      described_class.delete_all_by(leaver)

      expect(ids).to eq([ top.id, sibling.id, under_sibling.id ])
      expect(CommentLike.count).to eq(0)
    end

    it "同じ並びに自分のコメントが2つ（上下の関係・別の枝）あっても消せる。ほかの並びとほかの投稿は残る" do
      top = create(:comment, post: target)
      upper = create(:comment, parent_comment: top, user: leaver)
      middle = create(:comment, parent_comment: upper)
      lower = create(:comment, parent_comment: middle, user: leaver)
      replies_under(lower, 20)
      branch = create(:comment, parent_comment: top)
      separate = create(:comment, parent_comment: branch, user: leaver)
      replies_under(separate, 2)
      other_thread = chain(2)
      elsewhere = create(:post)
      own_top = create(:comment, post: elsewhere, user: leaver)
      replies_under(own_top, 20)
      remaining_elsewhere = chain(1, post: elsewhere)

      described_class.delete_all_by(leaver)

      expect(ids).to eq([ top.id, branch.id ] + other_thread.map(&:id) + remaining_elsewhere.map(&:id))
    end

    it "自分のコメントがなければ、何も消さない" do
      list = chain(2)

      described_class.delete_all_by(leaver)

      expect(ids).to eq(list.map(&:id))
    end

    it "コメント（並び）が1件でも3件でも、SQL の本数は同じ" do
      counts = [ 1, 3 ].map do |size|
        author = create(:user)
        size.times do
          mine = create(:comment, post: create(:post), user: author)
          replies_under(mine, 2)
        end

        queries_of { described_class.delete_all_by(author) }.size
      end

      expect(counts.last).to eq(counts.first)
      expect(ids).to be_empty
    end
  end
end
