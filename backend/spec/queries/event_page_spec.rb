require "rails_helper"

# イベントの投稿を、イベントの順に読む（event.md 4.10・book.md 5.7、detailed-design.md 2.6）
RSpec.describe EventPage do
  let(:user) { create(:user) }

  # 開始を hours 時間後にする（マイナスは過去）。終了は1時間後
  def event_at(hours, canceled: false, **attributes)
    starts_at = hours.hours.from_now.change(min: 0, sec: 0, usec: 0)
    create(:event, post: create(:post, user: user, post_type: "event"), starts_at: starts_at,
                   ends_at: starts_at + 1.hour, deadline_at: starts_at,
                   canceled_at: (Time.current if canceled), **attributes)
  end

  def ids(posts)
    posts.map { |post| post.event.id }
  end

  def read_all
    pages = []
    cursor = nil
    loop do
      posts, cursor = described_class.sections(Post.all, cursor: cursor)
      pages << ids(posts)
      break unless cursor
    end
    pages
  end

  it "これから・開催中は開始が近い順、終わった・中止は開始が新しい順" do
    far = event_at(48)
    near = event_at(24)
    ongoing = create(:event, :ongoing, post: create(:post, user: user, post_type: "event"))
    canceled = event_at(72, canceled: true)
    old = event_at(-48)
    recent = event_at(-24)
    create(:post, user: user)

    posts, next_cursor = described_class.sections(Post.all, cursor: nil)

    expect(ids(posts)).to eq([ ongoing.id, near.id, far.id, canceled.id, recent.id, old.id ])
    expect(next_cursor).to be_nil
  end

  it "終了のちょうどは、終わったほうに入る" do
    event = event_at(24)

    travel_to(event.ends_at) do
      expect(described_class.unfinished(Post.all, now: Time.current, position: nil, limit: 10)).to be_empty
      expect(ids(described_class.finished(Post.all, now: Time.current, position: nil, limit: 10))).to eq([ event.id ])
    end
  end

  it "開始が同じなら、イベントの id の順（これからは小さい順、終わったは大きい順）" do
    upcoming = Array.new(2) { event_at(24) }
    finished = Array.new(2) { event_at(-24) }

    posts, = described_class.sections(Post.all, cursor: nil)

    expect(ids(posts)).to eq(upcoming.map(&:id) + finished.map(&:id).reverse)
  end

  it "同じ開始の時刻が20件目と21件目をまたいでも、抜け・重なりがない" do
    upcoming = Array.new(21) { event_at(24) }
    finished = Array.new(21) { event_at(-24) }

    expect(read_all).to eq([
      upcoming.first(20).map(&:id),
      [ upcoming.last.id, *finished.reverse.first(19).map(&:id) ],
      finished.reverse.drop(19).map(&:id)
    ])
  end

  it "1つ目がちょうど20件でも、次のページは2つ目の最初から" do
    upcoming = Array.new(20) { |index| event_at(24 + index) }
    finished = event_at(-24)

    expect(read_all).to eq([ upcoming.map(&:id), [ finished.id ] ])
  end

  it "1つ目が19件なら、同じページに2つ目の最初が入る" do
    upcoming = Array.new(19) { |index| event_at(24 + index) }
    finished = Array.new(2) { |index| event_at(-24 - index) }

    expect(read_all).to eq([ [ *upcoming.map(&:id), finished.first.id ], [ finished.last.id ] ])
  end

  it "読めない目印・知らない区切りは 400" do
    cursors = [ "x", PageCursor.encode(t: Time.current, i: 1), PageCursor.encode(s: 3, t: Time.current, i: 1),
                PageCursor.encode(s: 1), PageCursor.encode(s: 2, t: "きのう", i: 1) ]

    cursors.each do |cursor|
      expect(post_error { described_class.sections(Post.all, cursor: cursor) }).to eq("BAD_REQUEST"), cursor
    end
  end
end
