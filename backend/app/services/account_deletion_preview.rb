# 退会の下見（authentication.md 4.5・detailed-design.md 3.7）。退会すると起きることを読むだけで、何も変えない。
# SQL の本数は、グループやイベントの数によらない
class AccountDeletionPreview
  Result = Data.define(:groups, :group_stats, :hosted_events, :applications, :event_stats)

  def self.call(user:)
    now = Time.current
    groups = Group.where(owner_id: user.id).order(:id).to_a
    # 自分が開いたものだけ。自分のグループの中の、ほかの人のイベントは入れない
    hosted = in_start_order(Event.joins(:post).where(posts: { user_id: user.id }).active(now))
    applications = in_start_order(Event.applied_by(user, now: now))

    Result.new(groups: groups,
               group_stats: GroupStats.for(viewer: user, group_ids: groups.map(&:id)),
               hosted_events: hosted,
               applications: applications,
               event_stats: EventStats.for(viewer: user, events: hosted + applications))
  end

  # 開始の早い順（同じなら id の小さい順）
  def self.in_start_order(events)
    events.order(:starts_at, :id).to_a
  end
  private_class_method :in_start_order
end
