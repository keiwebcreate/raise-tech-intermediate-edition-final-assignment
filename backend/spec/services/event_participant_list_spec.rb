require "rails_helper"

# 参加者の一覧（event.md 4.9、detailed-design.md 3.7）
RSpec.describe EventParticipantList do
  let(:host) { create(:user) }
  let(:event) { create(:event, post: create(:post, user: host, post_type: "event"), capacity: 3) }

  def participate(status: "participating", created_at: Time.current)
    create(:event_participation, event: event, status: status, created_at: created_at).user
  end

  def list(viewer)
    described_class.call(viewer: viewer, event: Event.find(event.id))
  end

  it "開催者と、申し込んだ順の参加者。開催者は participants に入らない" do
    later = participate(created_at: 1.minute.ago)
    earlier = participate(created_at: 2.minutes.ago)
    participate(status: "waiting")

    result = list(create(:user))

    expect(result.host).to eq(host)
    expect(result.participants).to eq([ earlier, later ])
    expect(result.waiting_count).to eq(1)
  end

  it "キャンセル待ちの人は、開催者にだけ順番どおりに返す" do
    second = participate(status: "waiting", created_at: 1.minute.ago)
    first = participate(status: "waiting", created_at: 2.minutes.ago)

    expect(list(host).waiting).to eq([ first, second ])
    expect(list(create(:user)).waiting).to be_nil
    expect(list(first).waiting).to be_nil
  end

  it "キャンセル待ちは先頭の100人まで。人数は全部" do
    users = create_list(:user, 101)
    rows = users.map.with_index do |user, index|
      { event_id: event.id, user_id: user.id, status: "waiting", created_at: 1.hour.ago + index.seconds,
        updated_at: 1.hour.ago }
    end
    EventParticipation.insert_all!(rows)

    result = list(host)

    expect(result.waiting).to eq(users.first(100))
    expect(result.waiting_count).to eq(101)
  end

  it "出す人の id をまとめて返す（フォローの状態を1回で読む）" do
    participant = participate
    waiting = participate(status: "waiting")

    expect(list(host).user_ids).to contain_exactly(host.id, participant.id, waiting.id)
    expect(list(participant).user_ids).to contain_exactly(host.id, participant.id)
  end
end
