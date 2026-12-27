# グループの返事の形をそろえる。数と立場・フォローの状態は、まとめて読む（N+1 を起こさない）
module GroupRendering
  private

  def render_group(group, status: :ok)
    stats = group_stats([ group ])
    params = { stats: stats, applications_to_cancel: applications_to_cancel(group, stats.my_status(group)) }
    render json: GroupDetailResource.new(group, params: params).serialize, status: status
  end

  # groups は includes(:owner) で読んだ並び
  def group_json(groups)
    GroupResource.new(groups, params: { stats: group_stats(groups) }).to_h
  end

  def group_stats(groups)
    GroupStats.for(viewer: current_user, group_ids: groups.map(&:id))
  end

  # いま退会すると取り消しになる申し込みの数。status は見ている人の立場
  def applications_to_cancel(group, status)
    return 0 unless group.withdraws_applications?(status)

    Event.in_group(group).applied_by(current_user, now: Time.current).count
  end

  # UserListItem を含む返事（メンバー・承認待ち）に要るもの
  def user_list_params(memberships)
    status = FollowStatus.for(viewer: current_user, user_ids: memberships.map(&:user_id))
    { viewer: current_user, follow_status: status }
  end
end
