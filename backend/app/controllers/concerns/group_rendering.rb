# グループの返事の形をそろえる。数と立場・フォローの状態は、まとめて読む（N+1 を起こさない）
module GroupRendering
  private

  def render_group(group, status: :ok)
    render json: group_json([ group ]).first, status: status
  end

  # groups は includes(:owner) で読んだ並び
  def group_json(groups)
    stats = GroupStats.for(viewer: current_user, group_ids: groups.map(&:id))
    GroupResource.new(groups, params: { stats: stats }).to_h
  end

  # UserListItem を含む返事（メンバー・承認待ち）に要るもの
  def user_list_params(memberships)
    status = FollowStatus.for(viewer: current_user, user_ids: memberships.map(&:user_id))
    { viewer: current_user, follow_status: status }
  end
end
