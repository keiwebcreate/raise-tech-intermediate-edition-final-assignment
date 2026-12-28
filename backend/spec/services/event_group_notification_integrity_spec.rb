require "rails_helper"

# #104 手順6。通知ときっかけの行が同時に確定し、複数イベントでも宛先が崩れないこと。
RSpec.describe "イベントとグループの通知の整合性" do
  include EventNotificationHelpers
  before { event_notification_fixture }

  def membership(user, pending: false)
    create(:group_membership, *(pending ? [ :pending ] : []), group: @group, user: user)
  end

  def change_membership(operation)
    case operation
    when "退会"
      GroupMembershipService.leave(group_id: @group.id, user: @people[0])
    when "除外"
      GroupMembershipService.remove(owner: @host, group_id: @group.id, username: @people[0].username)
    when "承認制への変更"
      edit_group(join_policy: "approval")
    end
  end

  %w[退会 除外 承認制への変更].each do |operation|
    it "#{operation}で3イベントの先頭だけが繰り上がり、それぞれに #9 が1件ずつ届く" do
      @group.update!(join_policy: "approval") unless operation == "承認制への変更"
      membership(@people[0]) unless operation == "承認制への変更"
      @people[1..3].each { |user| membership(user) }
      events = [ @event, *2.times.map { |i| group_event(group: @group, title: "繰り上げ#{i}", capacity: 2) } ]
      events.each do |event|
        @people.first(2).each { |user| seat(user, event: event) }
        seat(@people[2], event: event, status: "waiting", created_at: 2.minutes.ago)
        seat(@people[3], event: event, status: "waiting", created_at: 1.minute.ago)
      end

      change_membership(operation)

      expected = events.flat_map do |event|
        canceled = if operation == "承認制への変更"
          event_notice("event_application_revoked", @people[0], event: event, post_id: nil)
        else
          event_notice("event_participation_canceled", @host, event: event, actor: @people[0])
        end
        [ canceled, event_notice("event_promoted", @people[2], event: event) ]
      end
      expect_notices(*expected)
      events.each do |event|
        expect(EventParticipation.where(event: event).pluck(:user_id, :status)).to match_array(
          [ [ @people[1].id, "participating" ], [ @people[2].id, "participating" ], [ @people[3].id, "waiting" ] ]
        )
      end
    end
  end

  def state
    [ Group, GroupMembership, Post, Event, EventParticipation, Notification ]
      .to_h { |model| [ model.name, model.order(:id).map(&:attributes) ] }
  end

  def fail_notification_write(at: 1)
    calls = 0
    allow(Notification).to receive(:insert_all!).and_wrap_original do |original, *args, **kwargs|
      calls += 1
      raise ActiveRecord::StatementInvalid, "通知書込失敗" if calls == at

      original.call(*args, **kwargs)
    end
  end

  it "日時変更の通知保存が失敗すると、日時と題名も元に戻る" do
    seat(@people[0])
    before = state
    fail_notification_write

    expect { edit_event({ "title" => "戻る題名", "ends_at" => (@event.ends_at + 1.hour).iso8601 }) }
      .to raise_error(ActiveRecord::StatementInvalid, "通知書込失敗")

    expect(state).to eq(before)
  end

  %w[退会 除外 承認制への変更].each do |operation|
    it "#{operation}の繰り上げ通知が失敗すると、先に作った通知・申し込み・メンバー・参加方法も元に戻る" do
      @group.update!(join_policy: "approval") unless operation == "承認制への変更"
      membership(@people[0]) unless operation == "承認制への変更"
      membership(@people[1])
      seat(@people[0])
      seat(@people[1], status: "waiting")
      before = state
      fail_notification_write(at: 2) # #8/#13 を保存したあと、#9 の保存で失敗

      expect { change_membership(operation) }.to raise_error(ActiveRecord::StatementInvalid, "通知書込失敗")

      expect(state).to eq(before)
    end
  end

  it "個別承認の通知保存が失敗すると、承認待ちと日時が元に戻る" do
    @group.update!(join_policy: "approval")
    membership(@people[0], pending: true)
    before = state
    fail_notification_write

    expect { GroupMembershipService.approve(owner: @host, group_id: @group.id, username: @people[0].username) }
      .to raise_error(ActiveRecord::StatementInvalid, "通知書込失敗")

    expect(state).to eq(before)
  end

  it "全員承認の通知保存が失敗すると、全員の承認待ち・名前・参加方法が元に戻る" do
    @group.update!(join_policy: "approval")
    @people.first(2).each { |user| membership(user, pending: true) }
    before = state
    fail_notification_write

    expect { edit_group(name: "戻る名前", join_policy: "open") }
      .to raise_error(ActiveRecord::StatementInvalid, "通知書込失敗")

    expect(state).to eq(before)
  end

  it "投稿削除の通知保存が失敗すると、投稿・イベント・申し込みと既存通知が残る" do
    seat(@people[0])
    create(:notification, recipient: @host, actor: @people[0], notification_type: "post_liked", post_id: @event.post_id)
    before = state
    fail_notification_write

    expect { PostDeletionService.call(user: @host, post_id: @event.post_id) }
      .to raise_error(ActiveRecord::StatementInvalid, "通知書込失敗")

    expect(state).to eq(before)
  end

  it "グループ削除の #16 が失敗すると、先に作った #12 も戻り、グループ・投稿・メンバーが残る" do
    membership(@people[0])
    seat(@people[0])
    before = state
    fail_notification_write(at: 2)

    expect { GroupDeletionService.call(owner: @host, group_id: @group.id) }
      .to raise_error(ActiveRecord::StatementInvalid, "通知書込失敗")

    expect(state).to eq(before)
  end

  it "開催者の自分への申し込みは断り、通知も申し込みも作らない" do
    expect_api_error("HOST_CANNOT_APPLY") { EventParticipationService.apply(event_id: @event.id, user: @host) }
    expect(EventParticipation.where(event: @event)).to be_empty
    expect_notices
  end

  it "自分のグループへの参加・承認を呼んでも、自分への申請・承認通知を作らない" do
    @group.update!(join_policy: "approval")
    before = state
    GroupMembershipService.join(group_id: @group.id, user: @host)
    GroupMembershipService.approve(owner: @host, group_id: @group.id, username: @host.username)
    expect(state).to eq(before)
    expect_notices
  end
end
