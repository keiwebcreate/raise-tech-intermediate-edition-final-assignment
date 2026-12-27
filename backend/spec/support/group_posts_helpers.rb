# #86 のテストでだけ明示的に include する。既存のファクトリは変えない。
module GroupPostsHelpers
  def event_input
    starts_at = 3.days.from_now.change(min: 0, sec: 0, usec: 0)
    { title: "読書会", starts_at: starts_at.iso8601, ends_at: (starts_at + 2.hours).iso8601,
      location_type: "venue", venue: "会議室", capacity: 2, deadline_at: (starts_at - 1.day).iso8601 }
  end

  def expect_api_error(code, &block)
    expect(&block).to raise_error(ApiError) { |error| expect(error.code).to eq(code) }
  end

  def recorded_sql
    queries = []
    listener = ->(_name, _start, _finish, _id, payload) do
      queries << payload[:sql] unless payload[:name] == "SCHEMA" || payload[:cached]
    end
    ActiveSupport::Notifications.subscribed(listener, "sql.active_record") { yield }
    queries
  end

  def group_option(group)
    { "id" => group.id, "name" => group.name, "joinPolicy" => group.join_policy }
  end

  def group_event(group:, user: group.owner, **attributes)
    create(:event, post: create(:post, group: group, user: user, post_type: "event"), **attributes)
  end
end
