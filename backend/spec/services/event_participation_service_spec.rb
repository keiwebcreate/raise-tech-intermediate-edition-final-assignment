require "rails_helper"

RSpec.describe EventParticipationService, "通知（②）" do
  include EventNotificationHelpers
  before { event_notification_fixture }

  def apply_notice(user)
    described_class.apply(event_id: @event.id, user: user)
  end

  def cancel_notice(user)
    described_class.cancel(event_id: @event.id, user: user)
  end

  it "参加・待ち・開催中をまとめて取り消しても、#8 は参加と開催中だけで、終了と中止は対象外" do
    freeze_time do
      ongoing = group_event(group: @group, starts_at: 1.hour.ago, ends_at: 1.hour.from_now,
                             deadline_at: 2.hours.ago, title: "開催中")
      ended = group_event(group: @group, starts_at: 2.hours.ago, ends_at: Time.current, title: "終了")
      canceled = group_event(group: @group, canceled_at: Time.current, title: "中止")
      waiting = group_event(group: @group, title: "待ちだけ")
      [ @event, ongoing, ended, canceled ].each { |event| seat(@people[0], event: event) }
      seat(@people[0], event: waiting, status: "waiting")
      Group.transaction(isolation: :read_committed) do
        described_class.withdraw_all(user: @people[0], events: Event.in_group(@group))
      end
      expect_notices(*[ @event, ongoing ].map do |event|
        event_notice("event_participation_canceled", @host, event: event, actor: @people[0])
      end)
      expect(EventParticipation.where(user: @people[0]).pluck(:event_id)).to match_array([ ended.id, canceled.id ])
    end
  end

  it "#13 は開催中も対象で、終了と中止とメンバーの申し込みには届かない" do
    freeze_time do
      @event.update_columns(starts_at: 1.hour.ago, ends_at: 1.hour.from_now, deadline_at: 2.hours.ago)
      ended = group_event(group: @group, starts_at: 2.hours.ago, ends_at: Time.current, title: "終了")
      canceled = group_event(group: @group, canceled_at: Time.current, title: "中止")
      [ @event, ended, canceled ].each { |event| seat(@people[0], event: event) }
      create(:group_membership, group: @group, user: @people[1])
      seat(@people[1], status: "waiting")
      edit_group(join_policy: "approval")
      expect_notices(event_notice("event_application_revoked", @people[0], post_id: nil))
      expect(EventParticipation.where(event: @event, user: @people[1]).sole.status).to eq("waiting")
    end
  end

  it "複数の空席の繰り上げをまとめて知らせ、2回目の繰り上げでは増えない" do
    @people.first(3).each_with_index { |user, i| seat(user, status: "waiting", created_at: (3 - i).minutes.ago) }
    queries = recorded_sql do
      Event.transaction(isolation: :read_committed) { described_class.promote!(Event.lock.find(@event.id)) }
    end
    expect_notices(*@people.first(2).map { |user| event_notice("event_promoted", user) })
    expect(notification_inserts(queries).size).to eq(1)
    expect do
      Event.transaction(isolation: :read_committed) { described_class.promote!(Event.lock.find(@event.id)) }
    end.not_to change(Notification, :count)
    expect(EventParticipation.where(event: @event, status: "participating").count).to eq(2)
  end

  %w[apply cancel call_off].each do |operation|
    it "#{operation} の通知保存が失敗したら、申し込み・取り消し・中止も元に戻る" do
      seat(@people[0]) if operation == "cancel"
      seat(@people[1]) if operation == "call_off"
      before = EventParticipation.where(event: @event).map(&:attributes)
      allow(Notification).to receive(:insert_all!).and_raise(ActiveRecord::StatementInvalid, "通知保存失敗")
      allow(Notification).to receive(:insert!).and_raise(ActiveRecord::StatementInvalid, "通知保存失敗")
      arguments = operation == "call_off" ? { host: @host } : { user: @people[0] }
      expect { described_class.public_send(operation, event_id: @event.id, **arguments) }
        .to raise_error(ActiveRecord::StatementInvalid, "通知保存失敗")
      expect(@event.reload.canceled_at).to be_nil
      expect(EventParticipation.where(event: @event).map(&:attributes)).to eq(before)
      expect_notices
    end
  end

  it "#7 参加と待ちを開催者だけに知らせ、2回目は増やさず、取り消し後の申し込みは新しく知らせる" do
    @people.first(3).each { |user| apply_notice(user) }
    expected = @people.first(3).each_with_index.map do |user, i|
      event_notice(i < 2 ? "event_applied" : "event_waitlisted", @host, actor: user)
    end
    expect_notices(*expected)
    expect { @people.first(3).each { |user| apply_notice(user) } }.not_to change(Notification, :count)
    cancel_notice(@people[2])
    apply_notice(@people[2])
    expect_notices(*expected, event_notice("event_waitlisted", @host, actor: @people[2]))
  end

  it "#8 を先に開催者へ、#9 は繰り上がった先頭だけへ知らせる" do
    @people.first(2).each { |user| seat(user) }
    seat(@people[2], status: "waiting", created_at: 2.minutes.ago)
    seat(@people[3], status: "waiting", created_at: 1.minute.ago)
    cancel_notice(@people[0])
    expect_notices(event_notice("event_participation_canceled", @host, actor: @people[0]),
                   event_notice("event_promoted", @people[2]))
    expect(Notification.order(:id).pluck(:notification_type)).to eq(%w[event_participation_canceled event_promoted])
    expect(EventParticipation.where(event: @event, status: "participating").pluck(:user_id))
      .to match_array([ @people[1].id, @people[2].id ])
    expect { cancel_notice(@people[0]) }.not_to change(Notification, :count)
  end

  it "待ちの取り消しと申し込んでいない取り消しでは何も知らせない" do
    seat(@people[0], status: "waiting")
    cancel_notice(@people[0])
    cancel_notice(@people[1])
    expect(EventParticipation.where(event: @event)).to be_empty
    expect_notices
  end

  it "締め切りちょうどの取り消しは #8 だけで、待ちは繰り上がらない" do
    seat(@people[0])
    waiting = seat(@people[1], status: "waiting")
    travel_to(@event.deadline_at) { cancel_notice(@people[0]) }
    expect_notices(event_notice("event_participation_canceled", @host, actor: @people[0]))
    expect(waiting.reload.status).to eq("waiting")
  end

  it "#12 は参加と待ちだけへ届き、2回目の中止では増えない" do
    seat(@people[0])
    seat(@people[1], status: "waiting")
    described_class.call_off(event_id: @event.id, host: @host)
    expect_notices(*@people.first(2).map { |user| event_notice("event_canceled", user) })
    expect { described_class.call_off(event_id: @event.id, host: @host) }.not_to change(Notification, :count)
  end

  it "#13 は非メンバーの参加と待ちだけへ届き、#8 は作らず、メンバーを繰り上げる" do
    create(:group_membership, group: @group, user: @people[2])
    create(:group_membership, :pending, group: @group, user: @people[1])
    seat(@people[0])
    seat(@people[1], status: "waiting", created_at: 2.minutes.ago)
    seat(@people[2], status: "waiting", created_at: 1.minute.ago)
    edit_group(join_policy: "approval")
    expect_notices(event_notice("event_application_revoked", @people[0], post_id: nil),
                   event_notice("event_application_revoked", @people[1], post_id: nil),
                   event_notice("event_promoted", @people[2]))
    expect(EventParticipation.where(event: @event).pluck(:user_id, :status)).to eq([ [ @people[2].id, "participating" ] ])
    expect { edit_group(join_policy: "approval") }.not_to change(Notification, :count)
  end

  %w[apply cancel call_off].each do |operation|
    it "#{operation} は投稿の FOR SHARE をイベントの FOR UPDATE より先に取る" do
      seat(@people[0]) if operation == "cancel"
      arguments = operation == "call_off" ? { host: @host } : { user: @people[0] }
      queries = recorded_sql { described_class.public_send(operation, event_id: @event.id, **arguments) }
      post_lock = queries.index { |sql| sql.match?(/FROM `posts`.*FOR SHARE/) }
      event_lock = queries.index { |sql| sql.match?(/FROM `events`.*FOR UPDATE/) }
      expect([ post_lock, event_lock ]).to all(be_present)
      expect(post_lock).to be < event_lock
      # グループの可視性確認はロック前に許し、ロックで読んだ投稿はそのあと再読しない。
      reads_after_lock = queries.drop(post_lock + 1).grep(/\ASELECT .*FROM `posts`/)
      expect(reads_after_lock).to be_empty
    end
  end

  %w[withdraw_all withdraw_non_members].each do |operation|
    it "#{operation} は1件と3件で投稿をid順にまとめて共有ロックし、通知の INSERT は各1回" do
      counts = [ 1, 3 ].map do |size|
        target = create(:group, :approval, owner: @host)
        events = size.times.map { group_event(group: target, title: "#{operation}-#{size}") }
        events.each { |event| seat(@people[0], event: event) }
        queries = recorded_sql do
          Group.transaction(isolation: :read_committed) do
            locked = Group.lock.find(target.id)
            if operation == "withdraw_all"
              described_class.withdraw_all(user: @people[0], events: Event.in_group(locked))
            else
              described_class.withdraw_non_members(group: locked)
            end
          end
        end
        post_locks = queries.grep(/\ASELECT .*FROM `posts`.*FOR SHARE/)
        expect(post_locks.size).to eq(1)
        expect(post_locks.sole).to match(/ORDER BY `posts`.`id` ASC/)
        expect(queries.index(post_locks.sole)).to be < queries.index { |sql| sql.match?(/FROM `events`.*FOR UPDATE/) }
        expect(queries.grep(/JOIN .*FOR (?:SHARE|UPDATE)/)).to be_empty
        type = operation == "withdraw_all" ? "event_participation_canceled" : "event_application_revoked"
        expected = events.map do |event|
          event_notice(type, operation == "withdraw_all" ? @host : @people[0], event: event,
                       actor: operation == "withdraw_all" ? @people[0] : nil,
                       post_id: operation == "withdraw_all" ? event.post_id : nil)
        end
        expect_notices(*expected, scope: Notification.where(subject_text: "#{operation}-#{size}"))
        notification_inserts(queries).size
      end
      expect(counts).to eq([ 1, 1 ])
    end
  end
end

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
      notifications = queries.grep(/\AINSERT INTO `notifications`/).size
      { deletes: deletes, per_event: per_event, notifications: notifications,
        other: queries.size - deletes - per_event.values.sum - notifications }
    end

    expect(measurements.map { |item| item[:deletes] }).to eq([ 1, 1 ])
    expect(measurements.map { |item| item[:notifications] }).to eq([ 2, 4 ])
    expect(measurements.map { |item| item[:per_event] })
      .to eq([ { count: 1, waiting: 1, promote: 1 }, { count: 3, waiting: 3, promote: 3 } ])
    expect(measurements.last[:other]).to eq(measurements.first[:other])
  end
end
