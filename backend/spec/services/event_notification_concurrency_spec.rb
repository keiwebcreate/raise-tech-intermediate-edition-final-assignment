require "rails_helper"

# 計画②の5組を各5回。最大3スレッドで、例外も全員の終了後に検査する。
RSpec.describe "イベントとグループの通知の同時実行（②）", aggregate_failures: true do
  include EventNotificationHelpers
  self.use_transactional_tests = false
  before { event_notification_fixture }

  after do
    ids = [ @host&.id, *@people&.map(&:id) ].compact
    Notification.where(recipient_id: ids).or(Notification.where(actor_id: ids)).delete_all
    Post.where(user_id: ids).delete_all
    Group.where(owner_id: ids).delete_all
    User.where(id: ids).delete_all
    expect(Notification.where(recipient_id: ids).count).to eq(0)
    expect(Post.where(user_id: ids).count).to eq(0)
    expect(Group.where(owner_id: ids).count).to eq(0)
    expect(User.where(id: ids).count).to eq(0)
  end

  def simultaneous(*jobs)
    ready = Queue.new
    start = Queue.new
    @capacity_counts = Queue.new
    # 削除後の0人だけでなく、実際の追加・繰り上げの直後も同じ接続で人数を見る。
    listener = ActiveSupport::Notifications.subscribe("sql.active_record") do |_name, _start, _finish, _id, payload|
      if Thread.current[:notification_job] && !payload[:exception] &&
         payload[:sql].match?(/\A(?:INSERT INTO|UPDATE) `event_participations`/)
        @capacity_counts << EventParticipation.where(event_id: @event.id, status: "participating").count
      end
    end
    threads = jobs.map.with_index do |job, index|
      Thread.new do
        ActiveRecord::Base.connection_pool.with_connection do
          Thread.current[:notification_job] = index
          ready << true
          start.pop
          job.call
          "OK"
        rescue ApiError => error
          error.code
        rescue StandardError => error
          error
        ensure
          Thread.current[:notification_job] = nil
        end
      end
    end
    jobs.size.times { ready.pop }
    jobs.size.times { start << true }
    threads.each(&:join)
    threads.map(&:value)
  ensure
    threads&.each(&:join)
    ActiveSupport::Notifications.unsubscribe(listener) if listener
  end

  def round_event(round, approval: false)
    @group.update!(join_policy: "approval") if approval
    @event = create(:event, id: 730_010 + round, capacity: 2, title: "同時の通知#{round}",
                    post: create(:post, id: 720_010 + round, user: @host, group: @group, post_type: "event"))
  end

  def round_notifications
    Notification.where(subject_text: @event.title)
  end

  def expect_capacity
    expect(EventParticipation.where(event_id: @event.id, status: "participating").count).to be <= @event.capacity
    counts = Array.new(@capacity_counts.size) { @capacity_counts.pop }
    expect(counts).to all(be <= @event.capacity)
  end

  def apply_job(user)
    -> { EventParticipationService.apply(event_id: @event.id, user: user) }
  end

  def cancel_job(user)
    -> { EventParticipationService.cancel(event_id: @event.id, user: user) }
  end

  def delete_post_job
    -> { PostDeletionService.call(user: @host, post_id: @event.post_id) }
  end

  it "申し込み＋日時の変更＋参加の取り消しは、定員と起きた順に合う通知を守る" do
    5.times do |round|
      round_event(round)
      @people.first(2).each { |user| seat(user) }
      seat(@people[2], status: "waiting")
      order = Queue.new
      listener = ->(_name, _start, _finish, _id, payload) do
        if payload[:sql].match?(/\ASELECT .*FROM `events`.*FOR UPDATE/)
          order << Thread.current[:notification_job]
        end
      end
      change = -> { edit_event({ "ends_at" => (@event.ends_at + 1.hour).iso8601 }) }
      results = ActiveSupport::Notifications.subscribed(listener, "sql.active_record") do
        simultaneous(apply_job(@people[3]), change, cancel_job(@people[0]))
      end
      expect(results).to eq([ "OK" ] * 3)
      sequence = Array.new(order.size) { order.pop }
      expect(sequence).to match_array([ 0, 1, 2 ])
      recipients = @people.first(3).dup
      changed_for = []
      sequence.each do |operation|
        case operation
        when 0 then recipients << @people[3]
        when 1 then changed_for = recipients.dup
        when 2 then recipients.delete(@people[0])
        end
      end
      expected = [ event_notice("event_waitlisted", @host, actor: @people[3]),
                   event_notice("event_participation_canceled", @host, actor: @people[0]),
                   event_notice("event_promoted", @people[2]) ]
      expected += changed_for.map { |user| event_notice("event_time_changed", user) }
      expect_notices(*expected, scope: round_notifications)
      expect(EventParticipation.where(event: @event, status: "participating").pluck(:user_id))
        .to match_array(@people.values_at(1, 2).map(&:id))
      expect_capacity
    end
  end

  it "投稿の削除＋申し込み＋取り消しは、申し込めて残った人へ中止が1件だけ届く" do
    5.times do |round|
      round_event(round)
      @people.first(2).each { |user| seat(user) }
      seat(@people[2], status: "waiting")
      results = simultaneous(delete_post_job, apply_job(@people[3]), cancel_job(@people[0]))
      expect(results.first).to eq("OK")
      expect(results.drop(1)).to all(be_in([ "OK", "POST_NOT_FOUND" ]))
      recipients = @people.values_at(1, 2)
      recipients << @people[0] unless results[2] == "OK"
      recipients << @people[3] if results[1] == "OK"
      expect_notices(*recipients.map { |user| event_notice("event_canceled", user, post_id: nil) },
                     scope: round_notifications)
      expect(Post.exists?(@event.post_id)).to be(false)
      expect(EventParticipation.where(event_id: @event.id)).to be_empty
      expect_capacity
    end
  end

  it "中止＋投稿の削除は、参加と待ちへ中止が1件ずつ残る" do
    5.times do |round|
      round_event(round)
      seat(@people[0])
      seat(@people[1], status: "waiting")
      results = simultaneous(-> { EventParticipationService.call_off(event_id: @event.id, host: @host) }, delete_post_job)
      expect(results[0]).to be_in([ "OK", "POST_NOT_FOUND" ])
      expect(results[1]).to eq("OK")
      expect_notices(*@people.first(2).map { |user| event_notice("event_canceled", user, post_id: nil) },
                     scope: round_notifications)
      expect(Post.exists?(@event.post_id)).to be(false)
      expect_capacity
    end
  end

  it "グループの削除＋申し込み＋投稿の編集は、申し込めた人へ中止が1件だけ残る" do
    5.times do |round|
      # 削除したグループを次のラウンドに持ち越さない。
      @group = create(:group, owner: @host, name: "同時削除#{round}")
      round_event(round)
      @people.values_at(0, 3).each { |user| create(:group_membership, group: @group, user: user) }
      seat(@people[0])
      deletion = -> { GroupDeletionService.call(owner: @host, group_id: @group.id) }
      edit = -> { edit_event(nil, content: "編集した説明") }
      results = simultaneous(deletion, apply_job(@people[3]), edit)
      expect(results.first).to eq("OK")
      expect(results.drop(1)).to all(be_in([ "OK", "POST_NOT_FOUND" ]))
      recipients = [ @people[0] ]
      recipients << @people[3] if results[1] == "OK"
      expected = recipients.map { |user| event_notice("event_canceled", user, post_id: nil) }
      expected += @people.values_at(0, 3).map { |user| group_notice("group_deleted", user, group_id: nil) }
      expect_notices(*expected, scope: Notification.where(subject_text: [ @event.title, @group.name ]))
      expect(Group.exists?(@group.id)).to be(false)
      expect(Post.exists?(@event.post_id)).to be(false)
      expect(EventParticipation.where(event_id: @event.id)).to be_empty
      expect_capacity
    end
  end

  it "グループの退会＋日時の変更は、申し込みを残さず、定員と通知の相手を守る" do
    @group.update!(join_policy: "approval")
    @people.first(3).each { |user| create(:group_membership, group: @group, user: user) }
    5.times do |round|
      # 前ラウンドで退会した人を戻す。通知はファクトリでは作らない。
      create(:group_membership, group: @group, user: @people[0]) if round.positive?
      round_event(round)
      @people.first(2).each { |user| seat(user) }
      seat(@people[2], status: "waiting")
      order = Queue.new
      listener = ->(_name, _start, _finish, _id, payload) do
        if payload[:sql].match?(/\ASELECT .*FROM `events`.*FOR UPDATE/)
          order << Thread.current[:notification_job]
        end
      end
      leave = -> { GroupMembershipService.leave(group_id: @group.id, user: @people[0]) }
      change = -> { edit_event({ "ends_at" => (@event.ends_at + 1.hour).iso8601 }) }
      results = ActiveSupport::Notifications.subscribed(listener, "sql.active_record") { simultaneous(leave, change) }
      expect(results).to eq([ "OK", "OK" ])
      sequence = Array.new(order.size) { order.pop }
      expect(sequence).to match_array([ 0, 1 ])
      changed_for = sequence.first == 1 ? @people.first(3) : @people.values_at(1, 2)
      expected = [ event_notice("event_participation_canceled", @host, actor: @people[0]),
                   event_notice("event_promoted", @people[2]) ]
      expected += changed_for.map { |user| event_notice("event_time_changed", user) }
      expect_notices(*expected, scope: round_notifications)
      expect(GroupMembership.where(group: @group, user: @people[0])).to be_empty
      expect(EventParticipation.where(event: @event, user: @people[0])).to be_empty
      expect_capacity
    end
  end
end
