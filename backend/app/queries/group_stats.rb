# 並んでいるグループの、メンバー数と「見ている人の立場」をまとめて読む。グループの数によらず SQL は2回（N+1 を起こさない）
class GroupStats
  def self.for(viewer:, group_ids:)
    return new(viewer_id: viewer.id, counts: {}, statuses: {}) if group_ids.empty?

    # 承認待ちは数えない
    new(viewer_id: viewer.id,
        counts: GroupMembership.where(group_id: group_ids, status: "member").group(:group_id).count,
        statuses: GroupMembership.where(group_id: group_ids, user_id: viewer.id).pluck(:group_id, :status).to_h)
  end

  def initialize(viewer_id:, counts:, statuses:)
    @viewer_id = viewer_id
    @counts = counts
    @statuses = statuses
  end

  def member_count(group_id)
    @counts.fetch(group_id, 0)
  end

  # owner・member・pending。どれでもなければ nil
  def my_status(group)
    group.owner_id == @viewer_id ? "owner" : @statuses[group.id]
  end
end
