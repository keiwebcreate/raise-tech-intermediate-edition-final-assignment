require "rails_helper"

# 投稿の数と「自分がしたか」をまとめて読む（like.md 4.2）
RSpec.describe PostStats do
  let(:viewer) { create(:user) }
  let(:none) { create(:post) }
  let(:mine) { create(:post) }
  let(:others) { create(:post) }
  let(:both) { create(:post) }

  before do
    create(:post_like, post: mine, user: viewer)
    create_list(:post_like, 2, post: others)
    create(:post_like, post: both, user: viewer)
    create(:post_like, post: both)
    # 読まない投稿のいいね
    create(:post_like)
    top = create(:comment, post: mine)
    create(:comment, parent_comment: top)
    create_list(:comment, 2, post: others)
    create(:comment)
  end

  def stats(posts = [ none, mine, others, both ])
    described_class.for(viewer: viewer, post_ids: posts.map(&:id))
  end

  def queries
    count = 0
    counter = ->(*, payload) { count += 1 unless %w[SCHEMA TRANSACTION].include?(payload[:name]) }
    ActiveSupport::Notifications.subscribed(counter, "sql.active_record") { yield }
    count
  end

  it "投稿ごとの数と、見ている人がいいねしたかを返す" do
    result = stats

    expect([ none, mine, others, both ].map { |post| result.like_count(post.id) }).to eq([ 0, 1, 2, 2 ])
    expect([ none, mine, others, both ].map { |post| result.liked?(post.id) }).to eq([ false, true, false, true ])
  end

  it "投稿に直接付いたコメントの数を返す（返信は数えない）" do
    result = stats

    expect([ none, mine, others, both ].map { |post| result.comment_count(post.id) }).to eq([ 0, 1, 2, 0 ])
  end

  it "SQL は投稿の数によらず5回" do
    ids = [ none, mine, others, both ].map(&:id)

    expect(queries { described_class.for(viewer: viewer, post_ids: ids) }).to eq(5)
  end

  it "投稿がなければ SQL を送らない" do
    expect(queries { described_class.for(viewer: viewer, post_ids: []) }).to eq(0)
  end
end

RSpec.describe "PostStats のリポスト（#112 受け渡し5）" do
  include GroupPostsHelpers
  let(:viewer) { create(:user) }

  it "投稿ごとの行をそのまま数え、自分の状態と0件の初期値を返す" do
    posts = create_list(:post, 3)
    create(:repost, post: posts[0], user: viewer)
    create(:repost, post: posts[0])
    create(:repost, post: posts[1])
    create(:repost, user: viewer)
    result = PostStats.for(viewer: viewer, post_ids: posts.map(&:id))
    expect(posts.map { |post| result.repost_count(post.id) }).to eq([ 2, 1, 0 ])
    expect(posts.map { |post| result.reposted?(post.id) }).to eq([ true, false, false ])
  end

  it "1件でも3件でも SQL は5回" do
    posts = create_list(:post, 3)
    viewer
    counts = [ posts.first(1), posts ].map do |targets|
      recorded_sql { ActiveRecord::Base.uncached { PostStats.for(viewer: viewer, post_ids: targets.map(&:id)) } }
        .grep(/\ASELECT/).size
    end
    expect(counts).to eq([ 5, 5 ])
  end

  it "空なら SQL なしでリポスト0・false" do
    viewer
    result = nil
    expect(recorded_sql { result = PostStats.for(viewer: viewer, post_ids: []) }).to be_empty
    expect(result.repost_count(1)).to eq(0)
    expect(result.reposted?(1)).to be(false)
  end
end
