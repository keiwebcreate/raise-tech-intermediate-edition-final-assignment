require "rails_helper"

# イベントの人数と「見ている人の立場」をまとめて読む
RSpec.describe EventStats do
  let(:viewer) { create(:user) }
  let(:empty) { create(:event) }
  let(:joined) { create(:event, capacity: 2) }
  let(:waiting) { create(:event, capacity: 2) }
  let(:applied_at) { 1.hour.ago }

  def stats(events)
    described_class.for(viewer: viewer, events: events)
  end

  def participate(event, user = create(:user), status: "participating", created_at: applied_at)
    create(:event_participation, event: event, user: user, status: status, created_at: created_at)
  end

  def queries
    count = 0
    counter = ->(*, payload) { count += 1 unless %w[SCHEMA TRANSACTION].include?(payload[:name]) }
    ActiveSupport::Notifications.subscribed(counter, "sql.active_record") { yield }
    count
  end

  it "申し込みがなければ0人で、立場も順番もない" do
    result = stats([ empty ])

    expect([ result.participant_count(empty.id), result.waiting_count(empty.id) ]).to eq([ 0, 0 ])
    expect([ result.my_status(empty.id), result.my_waiting_number(empty.id) ]).to eq([ nil, nil ])
  end

  it "イベントごとの人数と立場を、混ぜずに返す" do
    participate(joined, viewer)
    participate(joined)
    participate(joined, status: "waiting")
    2.times { participate(waiting) }
    participate(waiting, status: "waiting", created_at: applied_at - 1.minute)
    participate(waiting, viewer, status: "waiting")
    participate(waiting, status: "waiting", created_at: applied_at + 1.minute)
    participate(create(:event)) # 読まないイベント

    result = stats([ empty, joined, waiting ])

    ids = [ empty.id, joined.id, waiting.id ]
    expect(ids.map { |id| result.participant_count(id) }).to eq([ 0, 2, 2 ])
    expect(ids.map { |id| result.waiting_count(id) }).to eq([ 0, 1, 3 ])
    expect(ids.map { |id| result.my_status(id) }).to eq([ nil, "participating", "waiting" ])
    expect(ids.map { |id| result.my_waiting_number(id) }).to eq([ nil, nil, 2 ])
  end

  it "申し込んだ日時が同じ待ちは、id の順" do
    participate(waiting, status: "waiting")
    participate(waiting, viewer, status: "waiting")
    participate(waiting, status: "waiting")

    expect(stats([ waiting ]).my_waiting_number(waiting.id)).to eq(2)
  end

  it "前の人が繰り上がると、番号が1つ減る" do
    first = participate(waiting, status: "waiting")
    participate(waiting, viewer, status: "waiting")

    first.update!(status: "participating")

    expect(stats([ waiting ]).my_waiting_number(waiting.id)).to eq(1)
  end

  it "返すときの時刻を持つ" do
    freeze_time { expect(stats([ empty ]).now).to eq(Time.current) }
  end

  it "SQL はイベントの数によらず3回まで" do
    participate(joined, viewer)
    participate(waiting, viewer, status: "waiting")
    events = [ empty, joined, waiting ]

    expect(queries { described_class.for(viewer: viewer, events: events) }).to eq(3)
    expect(queries { described_class.for(viewer: viewer, events: [ empty, joined ]) }).to eq(2)
  end

  it "イベントがなければ SQL を送らない" do
    viewer # 数える前に作っておく
    expect(queries { described_class.for(viewer: viewer, events: []) }).to eq(0)
  end
end
