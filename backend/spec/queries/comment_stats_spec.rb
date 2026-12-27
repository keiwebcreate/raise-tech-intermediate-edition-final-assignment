require "rails_helper"

# コメントのいいねの数・返信の数と「自分がしたか」をまとめて読む（comment.md 4.3、like.md 4.4）
RSpec.describe CommentStats do
  let(:viewer) { create(:user) }
  let(:target) { create(:post) }
  let(:none) { create(:comment, post: target) }
  let(:top) { create(:comment, post: target) }
  let(:reply) { create(:comment, parent_comment: top) }
  # 返信への返信
  let(:nested) { create(:comment, parent_comment: reply) }

  before do
    create(:comment_like, comment: top, user: viewer)
    create(:comment_like, comment: top)
    create(:comment_like, comment: reply)
    nested
    create(:comment, parent_comment: top)
    # 読まないコメントのいいねと返信
    other = create(:comment)
    create(:comment_like, comment: other, user: viewer)
    create(:comment, parent_comment: other)
    none
  end

  def comments
    [ none, top, reply, nested ]
  end

  def stats
    described_class.for(viewer: viewer, comment_ids: comments.map(&:id))
  end

  def queries
    count = 0
    counter = ->(*, payload) { count += 1 unless %w[SCHEMA TRANSACTION].include?(payload[:name]) }
    ActiveSupport::Notifications.subscribed(counter, "sql.active_record") { yield }
    count
  end

  it "いいねの数と、見ている人がいいねしたか" do
    result = stats

    expect(comments.map { |comment| result.like_count(comment.id) }).to eq([ 0, 2, 1, 0 ])
    expect(comments.map { |comment| result.liked?(comment.id) }).to eq([ false, true, false, false ])
  end

  it "返信の返信は、一番上の threadReplyCount に入り、replyCount には入らない" do
    result = stats

    expect(comments.map { |comment| result.reply_count(comment.id) }).to eq([ 0, 2, 1, 0 ])
    expect(comments.map { |comment| result.thread_reply_count(comment.id) }).to eq([ 0, 3, 0, 0 ])
  end

  it "SQL はコメントの数によらず4回" do
    ids = comments.map(&:id)

    expect(queries { described_class.for(viewer: viewer, comment_ids: ids) }).to eq(4)
  end

  it "コメントがなければ SQL を送らない" do
    expect(queries { described_class.for(viewer: viewer, comment_ids: []) }).to eq(0)
  end
end
