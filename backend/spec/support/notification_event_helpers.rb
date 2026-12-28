# #104 でだけ include する。人・投稿・イベント・グループの ID は別の範囲に置く。
module EventNotificationHelpers
  include GroupPostsHelpers

  def event_notification_fixture
    @host = create(:user, id: 710_001)
    @people = 5.times.map { |i| create(:user, id: 710_002 + i) }
    @group = create(:group, id: 740_001, owner: @host, name: "通知のグループ")
    @event = create(:event, id: 730_001, capacity: 2, title: "通知のイベント",
                   post: create(:post, id: 720_001, user: @host, group: @group, post_type: "event"))
  end

  def seat(user, event: @event, status: "participating", **attributes)
    create(:event_participation, user: user, event: event, status: status, **attributes)
  end

  def event_notice(type, recipient, event: @event, actor: nil, post_id: event.post_id)
    notice_values(type, recipient, actor: actor, post_id: post_id, subject: event.title)
  end

  def group_notice(type, recipient, actor: nil, group: @group, group_id: group.id)
    notice_values(type, recipient, actor: actor, group_id: group_id, subject: group.name)
  end

  def notice_values(type, recipient, subject:, actor: nil, post_id: nil, group_id: nil)
    { "recipient_id" => recipient.id, "notification_type" => type, "actor_id" => actor&.id,
      "post_id" => post_id, "group_id" => group_id, "comment_id" => nil, "subject_text" => subject,
      "excerpt" => nil, "dedupe_key" => nil, "read_at" => nil }
  end

  # 全通知を比較するので、余計な相手・種類・重複も失敗になる。
  def expect_notices(*expected, scope: Notification.all)
    columns = %w[recipient_id notification_type actor_id post_id group_id comment_id subject_text excerpt dedupe_key read_at]
    actual = scope.map { |row| row.attributes.slice(*columns) }
    expect(actual).to match_array(expected)
  end

  def edit_event(value, **attributes)
    PostEditor.call(user: @host, post_id: @event.post_id, attributes: attributes.merge(event: value))
  end

  def edit_group(**attributes)
    GroupEditor.call(owner: @host, group_id: @group.id, attributes: attributes)
  end

  def notification_inserts(queries)
    queries.grep(/\AINSERT (?:IGNORE )?INTO `notifications`/)
  end

  # パスワードの計算を1,001回繰り返さず、人の行をまとめて作る。
  def bulk_notification_users(size)
    now = Time.current
    rows = size.times.map do |i|
      { id: 750_000 + i, email: "notification-bulk-#{i}@example.com", username: "n_bulk_#{i}",
        display_name: "通知の人#{i}", display_name_normalized: "通知の人#{i}",
        password_digest: @host.password_digest, created_at: now, updated_at: now }
    end
    User.insert_all!(rows)
    User.where(id: rows.pluck(:id)).order(:id).to_a
  end
end
