require "rails_helper"

# 自分のイベント（event.md 4.10・7.2）
RSpec.describe MyEvents do
  let(:user) { create(:user) }
  let(:other) { create(:user) }

  def event_at(hours, host: other, canceled: false)
    starts_at = hours.hours.from_now.change(min: 0, sec: 0, usec: 0)
    create(:event, post: create(:post, user: host, post_type: "event"), starts_at: starts_at,
                   ends_at: starts_at + 1.hour, deadline_at: starts_at, canceled_at: (Time.current if canceled))
  end

  def join(event, status: "participating")
    create(:event_participation, event: event, user: user, status: status)
    event
  end

  def ids(tab, cursor: nil)
    posts, = described_class.call(user: user, tab: tab, cursor: cursor)
    posts.map { |post| post.event.id }
  end

  let!(:joined) { join(event_at(48)) }
  let!(:waiting) { join(event_at(24), status: "waiting") }
  let!(:hosted) { event_at(36, host: user) }
  let!(:joined_past) { join(event_at(-48)) }
  let!(:hosted_past) { event_at(-24, host: user) }
  let!(:joined_canceled) { join(event_at(72, canceled: true)) }
  let!(:hosted_canceled) { event_at(60, host: user, canceled: true) }

  # 出ないもの
  before do
    join(event_at(-72), status: "waiting") # キャンセル待ちのまま終わった
    join(event_at(96, canceled: true), status: "waiting") # キャンセル待ちのまま中止
    event_at(24) # ほかの人のイベントで、申し込んでいない
    event_at(-24)
    create(:post, user: user)
  end

  it "参加予定：参加・キャンセル待ちの、終わっていない・中止していないもの（開始が近い順）" do
    expect(ids("upcoming")).to eq([ waiting.id, joined.id ])
  end

  it "開いたイベント：自分が開いた、終わっていない・中止していないもの" do
    expect(ids("hosting")).to eq([ hosted.id ])
  end

  it "終わったイベント：開いた・参加者だったもので、終わった・中止したもの（開始の新しい順）" do
    expect(ids("past")).to eq([ joined_canceled.id, hosted_canceled.id, hosted_past.id, joined_past.id ])
  end

  it "終了のちょうどから、終わったイベントに移る" do
    travel_to(joined.ends_at) do
      expect(ids("upcoming")).to be_empty
      expect(ids("past")).to include(joined.id)
    end
  end

  it "見せる相手（Post.visible_to）を通して読む" do
    expect(Post).to receive(:visible_to).with(user).and_call_original

    ids("past")
  end

  it "20件ずつ、続きは目印で読む" do
    extra = Array.new(20) { |index| event_at(100 + index, host: user) }

    posts, cursor = described_class.call(user: user, tab: "hosting", cursor: nil)
    rest, last = described_class.call(user: user, tab: "hosting", cursor: cursor)

    expect(posts.map { |post| post.event.id }).to eq([ hosted.id, *extra.first(19).map(&:id) ])
    expect(rest.map { |post| post.event.id }).to eq([ extra.last.id ])
    expect(last).to be_nil
  end

  it "終わったイベントも、続きを読める" do
    extra = Array.new(20) { |index| event_at(-100 - index, host: user) }

    posts, cursor = described_class.call(user: user, tab: "past", cursor: nil)
    rest, = described_class.call(user: user, tab: "past", cursor: cursor)

    expect((posts + rest).map { |post| post.event.id })
      .to eq([ joined_canceled, hosted_canceled, hosted_past, joined_past, *extra ].map(&:id))
  end

  it "読めない目印は 400" do
    expect(post_error { ids("upcoming", cursor: "x") }).to eq("BAD_REQUEST")
  end
end
