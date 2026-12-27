require "rails_helper"

# 申し込み・取り消し・繰り上げ（event.md 4.3〜4.5。確かめる順は detailed-design.md 2.5）
RSpec.describe EventParticipationService do
  let(:host) { create(:user) }
  let(:event) { create(:event, post: create(:post, user: host, post_type: "event"), capacity: 2) }
  let(:users) { create_list(:user, 4) }

  def apply(user, event_id: event.id)
    described_class.apply(event_id: event_id, user: user)
  end

  def cancel(user, event_id: event.id)
    described_class.cancel(event_id: event_id, user: user)
  end

  # [ 申し込んだ人, 状態 ] の並び（申し込んだ順）
  def rows
    EventParticipation.where(event_id: event.id).applied_order.map { |row| [ row.user_id, row.status ] }
  end

  def expect_rows(*pairs)
    expect(rows).to eq(pairs.map { |user, status| [ user.id, status ] })
  end

  describe "申し込み" do
    it "席があれば参加、満席ならキャンセル待ち" do
      users.first(3).each { |user| apply(user) }

      expect_rows([ users[0], "participating" ], [ users[1], "participating" ], [ users[2], "waiting" ])
    end

    it "もう申し込んでいれば、何も変わらない" do
      apply(users[0])

      expect { apply(users[0]) }.not_to change { EventParticipation.sole.attributes }
    end

    it "締め切りのちょうどから EVENT_CLOSED" do
      travel_to(event.deadline_at - 1.second) { apply(users[0]) }
      travel_to(event.deadline_at) { expect(post_error { apply(users[1]) }).to eq("EVENT_CLOSED") }

      expect_rows([ users[0], "participating" ])
    end

    it "中止は EVENT_CANCELED。締め切りのあとでも中止が先" do
      event.update!(canceled_at: Time.current)

      expect(post_error { apply(users[0]) }).to eq("EVENT_CANCELED")
      travel_to(event.deadline_at) { expect(post_error { apply(users[0]) }).to eq("EVENT_CANCELED") }
      expect(rows).to be_empty
    end

    it "開催者は HOST_CANNOT_APPLY。締め切りのあとは EVENT_CLOSED が先" do
      expect(post_error { apply(host) }).to eq("HOST_CANNOT_APPLY")
      travel_to(event.deadline_at) { expect(post_error { apply(host) }).to eq("EVENT_CLOSED") }
      expect(rows).to be_empty
    end

    it "消えたイベントは POST_NOT_FOUND" do
      expect(post_error { apply(users[0], event_id: 0) }).to eq("POST_NOT_FOUND")
    end

    it "申し込んでいる人は、締め切りや中止のあとでも何もせず終わる" do
      apply(users[0])

      travel_to(event.deadline_at) { expect(post_error { apply(users[0]) }).to be_nil }
      event.update!(canceled_at: Time.current)
      expect(post_error { apply(users[0]) }).to be_nil
      expect_rows([ users[0], "participating" ])
    end
  end

  describe "取り消し" do
    before { users.each { |user| apply(user) } } # 参加2・待ち2

    it "参加者が抜けると、待ちの先頭だけが参加になる" do
      cancel(users[0])

      expect_rows([ users[1], "participating" ], [ users[2], "participating" ], [ users[3], "waiting" ])
    end

    it "待ちの人が抜けても、繰り上げない" do
      cancel(users[2])

      expect_rows([ users[0], "participating" ], [ users[1], "participating" ], [ users[3], "waiting" ])
    end

    it "締め切りのあとは、席が空いたまま" do
      travel_to(event.deadline_at) { cancel(users[0]) }

      expect_rows([ users[1], "participating" ], [ users[2], "waiting" ], [ users[3], "waiting" ])
    end

    it "開始のちょうどから EVENT_STARTED" do
      travel_to(event.starts_at) { expect(post_error { cancel(users[0]) }).to eq("EVENT_STARTED") }
      travel_to(event.starts_at - 1.second) { expect(post_error { cancel(users[0]) }).to be_nil }
    end

    it "中止は EVENT_CANCELED" do
      event.update!(canceled_at: Time.current)

      expect(post_error { cancel(users[0]) }).to eq("EVENT_CANCELED")
      expect(rows.size).to eq(4)
    end

    it "申し込んでいなければ、開始や中止のあとでも何もしない" do
      event.update!(canceled_at: Time.current)

      travel_to(event.starts_at) { expect(post_error { cancel(create(:user)) }).to be_nil }
      expect(rows.size).to eq(4)
    end

    it "取り消して申し込み直すと、待ちの最後になる" do
      cancel(users[0])
      apply(users[0])

      expect_rows([ users[1], "participating" ], [ users[2], "participating" ], [ users[3], "waiting" ],
                  [ users[0], "waiting" ])
    end

    it "消えたイベントは POST_NOT_FOUND" do
      expect(post_error { cancel(users[0], event_id: 0) }).to eq("POST_NOT_FOUND")
    end
  end

  describe "繰り上げ" do
    let(:applied_at) { 1.hour.ago }

    def wait(user, created_at: applied_at)
      create(:event_participation, :waiting, event: event, user: user, created_at: created_at)
    end

    def promote
      described_class.promote!(event)
    end

    it "申し込んだ日時が古い順。同じなら id の小さい順で、空いた席の数だけ" do
      wait(users[0])
      wait(users[1])
      wait(users[2])
      wait(users[3], created_at: applied_at - 1.second)

      promote

      expect_rows([ users[3], "participating" ], [ users[0], "participating" ], [ users[1], "waiting" ],
                  [ users[2], "waiting" ])
    end

    it "空きがなければ0人" do
      create_list(:event_participation, 2, event: event)
      waiting = wait(users[0])

      promote

      expect(waiting.reload.status).to eq("waiting")
    end

    it "締め切りのあとと中止のあとは繰り上げない" do
      waiting = wait(users[0])

      travel_to(event.deadline_at) { promote }
      expect(waiting.reload.status).to eq("waiting")

      event.update!(canceled_at: Time.current)
      promote
      expect(waiting.reload.status).to eq("waiting")
    end
  end

  describe "中止（call_off）" do
    def call_off(by: host, event_id: event.id)
      described_class.call_off(event_id: event_id, host: by)
    end

    before { users.first(3).each { |user| apply(user) } } # 参加2・待ち1

    it "canceled_at を入れる。申し込みは消さない" do
      call_off

      expect(event.reload.canceled_at).to be_within(5.seconds).of(Time.current)
      expect(rows.size).to eq(3)
    end

    it "開始のあと・終了の前はできる" do
      travel_to(event.starts_at) { expect(post_error { call_off }).to be_nil }

      expect(event.reload.canceled_at).to be_present
    end

    it "終了のちょうどから EVENT_ENDED" do
      travel_to(event.ends_at) { expect(post_error { call_off }).to eq("EVENT_ENDED") }

      expect(event.reload.canceled_at).to be_nil
    end

    it "2回目は何もしない。中止して終わったあとでも成功する" do
      call_off
      canceled_at = event.reload.canceled_at

      travel_to(1.minute.from_now) { expect(post_error { call_off }).to be_nil }
      travel_to(event.ends_at) { expect(post_error { call_off }).to be_nil }

      expect(event.reload.canceled_at).to eq(canceled_at)
    end

    it "開催者でない人は POST_NOT_FOUND（終了のあとや中止のあとでも）" do
      expect(post_error { call_off(by: users[0]) }).to eq("POST_NOT_FOUND")
      travel_to(event.ends_at) { expect(post_error { call_off(by: users[0]) }).to eq("POST_NOT_FOUND") }
      expect(event.reload.canceled_at).to be_nil
      call_off
      expect(post_error { call_off(by: users[0]) }).to eq("POST_NOT_FOUND")
    end

    it "ないイベントは POST_NOT_FOUND" do
      expect(post_error { call_off(event_id: 0) }).to eq("POST_NOT_FOUND")
    end

    it "中止のあとは、申し込みも取り消しもできず、繰り上げが起きない" do
      call_off

      expect(post_error { apply(users[3]) }).to eq("EVENT_CANCELED")
      expect(post_error { cancel(users[0]) }).to eq("EVENT_CANCELED")
      described_class.promote!(event.reload)
      expect_rows([ users[0], "participating" ], [ users[1], "participating" ], [ users[2], "waiting" ])
    end
  end
end

RSpec.describe EventParticipationService, "グループの申し込みの再確認" do
  include GroupPostsHelpers
  let(:user) { create(:user) }

  it "グループ外の申し込みでは groups の SQL がない" do
    event = create(:event)
    queries = recorded_sql { described_class.apply(event_id: event.id, user: user) }
    expect(queries.grep(/`groups`/)).to be_empty
    expect(EventParticipation.where(event: event, user: user).pluck(:status)).to eq([ "participating" ])
  end

  %w[open approval].each do |policy|
    %w[member pending stranger left].each do |role|
      it "#{policy}・#{role} は見られるときだけ申し込める" do
        group = create(:group, join_policy: policy)
        create(:group_membership, group: group, user: user) if role == "member"
        create(:group_membership, :pending, group: group, user: user) if role == "pending"
        create(:group_membership, group: group, user: user).destroy! if role == "left"
        event = group_event(group: group)
        if policy == "open" || role == "member"
          queries = recorded_sql { described_class.apply(event_id: event.id, user: user) }
          expect(queries.grep(/FROM `groups`.*FOR SHARE/i)).not_to be_empty
          expect(EventParticipation.where(event: event, user: user).count).to eq(1)
        else
          expect_api_error("POST_NOT_FOUND") { described_class.apply(event_id: event.id, user: user) }
          expect(EventParticipation.where(event: event, user: user)).to be_empty
        end
      end
    end
  end

  it "消えたイベントは 404" do
    event = create(:event)
    Post.where(id: event.post_id).delete_all
    expect_api_error("POST_NOT_FOUND") { described_class.apply(event_id: event.id, user: user) }
  end
end

RSpec.describe EventParticipationService, ".withdraw_all" do
  include GroupPostsHelpers
  let(:user) { create(:user) }
  let(:group) { create(:group, :approval) }

  it "READ COMMITTED の中で参加・待ち・開催中を消し、終了・中止・別の範囲・他人は残す" do
    active = group_event(group: group)
    waiting_event = group_event(group: group)
    ongoing = group_event(group: group, starts_at: 1.hour.ago, ends_at: 1.hour.from_now, deadline_at: 2.hours.ago)
    ended = group_event(group: group, starts_at: 2.hours.ago, ends_at: Time.current)
    canceled = group_event(group: group, canceled_at: Time.current)
    outside = create(:event)
    another = group_event(group: create(:group, :approval))
    [ active, ongoing, ended, canceled, outside, another ].each { |event| create(:event_participation, event: event, user: user) }
    create(:event_participation, :waiting, event: waiting_event, user: user)
    other = create(:event_participation, event: active)
    scope = Event.joins(:post).where(posts: { group_id: group.id })

    EventParticipation.transaction(isolation: :read_committed) do
      described_class.withdraw_all(user: user, events: scope)
    end

    expect(EventParticipation.where(user: user).pluck(:event_id)).to match_array([ ended, canceled, outside, another ].map(&:id))
    expect(EventParticipation.exists?(other.id)).to be(true)
  end
end

# 承認制に変えたとき、メンバーでない人の申し込みを取り消す（group.md 4.8・event.md 4.5）
RSpec.describe EventParticipationService, ".withdraw_non_members" do
  include GroupPostsHelpers
  let(:owner) { create(:user) }
  let(:group) { create(:group, :approval, owner: owner) }

  # 呼ぶ側と同じく、グループの行を排他ロックした READ COMMITTED の中で呼ぶ
  def withdraw(target = group)
    Group.transaction(isolation: :read_committed) do
      described_class.withdraw_non_members(group: Group.lock.find(target.id))
    end
  end

  def member(target = group)
    create(:group_membership, group: target).user
  end

  def join(event, user, waiting: false, **attributes)
    create(:event_participation, *(waiting ? [ :waiting ] : []), event: event, user: user, **attributes)
  end

  def rows(event)
    EventParticipation.where(event: event).pluck(:user_id, :status)
  end

  it "member の行がない人（承認待ち・抜けた人も）の申し込みだけを、参加もキャンセル待ちも消す" do
    joined = member
    stranger, applicant, left = create_list(:user, 3)
    create(:group_membership, :pending, group: group, user: applicant)
    create(:group_membership, group: group, user: left).destroy!
    event = group_event(group: group, user: member, capacity: 10)
    join(event, joined)
    join(event, owner)
    join(event, stranger)
    join(event, left)
    join(event, applicant, waiting: true)

    withdraw

    expect(rows(event)).to match_array([ [ joined.id, "participating" ], [ owner.id, "participating" ] ])
  end

  it "始まったイベントは消し、終了のちょうど・中止・ほかのグループ・外のイベントは残す" do
    freeze_time do
      stranger = create(:user)
      active = group_event(group: group)
      ongoing = group_event(group: group, starts_at: 1.hour.ago, ends_at: 1.hour.from_now, deadline_at: 2.hours.ago)
      ended = group_event(group: group, starts_at: 2.hours.ago, ends_at: Time.current)
      canceled = group_event(group: group, canceled_at: Time.current)
      another = group_event(group: create(:group, :approval, owner: owner))
      outside = create(:event)
      [ active, ongoing, ended, canceled, another, outside ].each { |event| join(event, stranger) }

      withdraw

      expect(EventParticipation.where(user: stranger).pluck(:event_id))
        .to match_array([ ended, canceled, another, outside ].map(&:id))
    end
  end

  it "開催者がもう抜けた人のイベントも対象にする" do
    stranger = create(:user)
    event = group_event(group: group, user: create(:user))
    join(event, stranger)

    withdraw

    expect(rows(event)).to be_empty
  end

  it "メンバーでない人が参加にもキャンセル待ちの先頭にもいるとき、繰り上がるのはメンバー。繰り上げは1回" do
    seated, waiting = member, member
    strangers = create_list(:user, 3)
    event = group_event(group: group, capacity: 3)
    join(event, strangers[0])
    join(event, strangers[1])
    join(event, seated)
    join(event, strangers[2], waiting: true, created_at: 3.minutes.ago)
    join(event, waiting, waiting: true, created_at: 2.minutes.ago)
    last = member
    join(event, last, waiting: true, created_at: 1.minute.ago)
    allow(described_class).to receive(:promote!).and_call_original

    withdraw

    expect(rows(event)).to match_array([ seated, waiting, last ].map { |user| [ user.id, "participating" ] })
    expect(described_class).to have_received(:promote!).once
  end

  [ -1, 0, 1 ].each do |seconds|
    it "締め切りまで#{seconds}秒：申し込みはいつも消し、締め切りの前だけ繰り上げる" do
      freeze_time do
        seated, waiting = member, member
        stranger = create(:user)
        event = group_event(group: group, capacity: 2, deadline_at: Time.current + seconds)
        join(event, stranger)
        join(event, seated)
        join(event, waiting, waiting: true)

        withdraw

        expect(rows(event)).to match_array(
          [ [ seated.id, "participating" ], [ waiting.id, seconds.positive? ? "participating" : "waiting" ] ]
        )
      end
    end
  end

  it "キャンセル待ちの行だけを消したイベントは繰り上げない" do
    seated, waiting = member, member
    stranger = create(:user)
    event = group_event(group: group, capacity: 2)
    join(event, seated)
    join(event, stranger, waiting: true, created_at: 2.minutes.ago)
    join(event, waiting, waiting: true, created_at: 1.minute.ago)
    allow(described_class).to receive(:promote!).and_call_original

    withdraw

    expect(rows(event)).to match_array([ [ seated.id, "participating" ], [ waiting.id, "waiting" ] ])
    expect(described_class).not_to have_received(:promote!)
  end

  it "対象の申し込みがなければ、何も変えない" do
    event = group_event(group: group)
    join(event, member)
    before = EventParticipation.order(:id).map(&:attributes)

    withdraw

    expect(EventParticipation.order(:id).map(&:attributes)).to eq(before)
  end

  { "中止" => { canceled_at: -> { Time.current } },
    "終了" => { starts_at: -> { 3.hours.ago }, ends_at: -> { 1.hour.ago }, deadline_at: -> { 4.hours.ago } } }
    .each do |label, changes|
    it "id を集めたあと、ロックを取る前に#{label}になったイベントは、何もしない" do
      stranger = create(:user)
      event = group_event(group: group)
      join(event, stranger)
      changed = false
      # id を集める読み取り（ロックなしの events の SELECT）の直後に、状態を変える
      listener = ->(_name, _start, _finish, _id, payload) do
        sql = payload[:sql]
        next if changed || !sql.match?(/\ASELECT .*FROM `events`/) || sql.include?("FOR UPDATE")

        changed = true
        Event.where(id: event.id).update_all(changes.transform_values(&:call))
      end

      ActiveSupport::Notifications.subscribed(listener, "sql.active_record") { withdraw }

      expect(changed).to be(true)
      expect(rows(event)).to eq([ [ stranger.id, "participating" ] ])
    end
  end

  it "途中の繰り上げが失敗したら、先の取り消しも戻る" do
    stranger = create(:user)
    events = 2.times.map { group_event(group: group) }
    events.each { |event| join(event, stranger) }
    calls = 0
    allow(described_class).to receive(:promote!).and_wrap_original do |original, event|
      calls += 1
      raise "繰り上げ失敗" if calls == 2

      original.call(event)
    end

    expect { withdraw }.to raise_error(RuntimeError, "繰り上げ失敗")

    expect(EventParticipation.where(user: stranger).count).to eq(2)
  end

  it "消す SQL とイベントの行のロックは、イベントの数によらず1回。繰り上げの分だけがイベントの数だけ増える" do
    measurements = [ 1, 3 ].map do |size|
      target = create(:group, :approval, owner: owner)
      seated, waiting = member(target), member(target)
      strangers = create_list(:user, 2)
      size.times do
        event = group_event(group: target, capacity: 2)
        join(event, strangers[0])
        join(event, seated)
        join(event, strangers[1], waiting: true, created_at: 2.minutes.ago)
        join(event, waiting, waiting: true, created_at: 1.minute.ago)
      end

      queries = recorded_sql { ActiveRecord::Base.uncached { withdraw(target) } }

      delete_at = queries.index { |sql| sql.start_with?("DELETE FROM `event_participations`") }
      expect(delete_at).not_to be_nil
      expect(queries.first(delete_at).grep(/FROM `event_participations` .*FOR UPDATE/)).not_to be_empty
      expect(queries.grep(/\ASELECT .*FROM `events` .*FOR UPDATE/).size).to eq(1)
      expect(queries.grep(/JOIN `posts`.*FOR UPDATE/)).to be_empty
      expect(EventParticipation.where(user: strangers)).to be_empty
      per_event = {
        count: queries.grep(/\ASELECT COUNT\(\*\) FROM `event_participations` /).size,
        waiting: queries.grep(/\ASELECT `event_participations`\.\* FROM `event_participations` .*'waiting'/).size,
        promote: queries.grep(/\AUPDATE `event_participations` /).size
      }
      deletes = queries.grep(/\ADELETE FROM `event_participations` /).size
      { deletes: deletes, per_event: per_event, other: queries.size - deletes - per_event.values.sum }
    end

    expect(measurements.map { |item| item[:deletes] }).to eq([ 1, 1 ])
    expect(measurements.map { |item| item[:per_event] })
      .to eq([ { count: 1, waiting: 1, promote: 1 }, { count: 3, waiting: 3, promote: 3 } ])
    expect(measurements.last[:other]).to eq(measurements.first[:other])
  end
end
