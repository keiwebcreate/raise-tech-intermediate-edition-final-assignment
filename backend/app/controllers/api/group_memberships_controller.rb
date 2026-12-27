module Api
  # 参加・退会・承認・お断り・外す（group.md 7.2・7.3）。判断は GroupMembershipService に書く。
  # ★参加方法や自分の行は、ここで先に読まない（サービスが、グループの行をロックしたあとに読む）
  class GroupMembershipsController < ApplicationController
    include GroupRendering

    wrap_parameters false

    def update
      GroupMembershipService.join(group_id: params[:id], user: current_user)
      render_current_group
    end

    def destroy
      GroupMembershipService.leave(group_id: params[:id], user: current_user)
      render_current_group
    end

    def approve
      membership, _approved = GroupMembershipService.approve(owner: current_user, group_id: params[:id],
                                                             username: params[:username])
      render json: GroupMemberResource.new(membership, params: user_list_params([ membership ])).serialize
    end

    def reject
      GroupMembershipService.reject(owner: current_user, group_id: params[:id], username: params[:username])
      head :no_content
    end

    def remove
      GroupMembershipService.remove(owner: current_user, group_id: params[:id], username: params[:username])
      head :no_content
    end

    private

    # 返事は、保存が終わったあとに読み直した数
    def render_current_group
      group = Group.includes(:owner).find_by(id: params[:id]) or raise ApiError.group_not_found
      render_group(group)
    end
  end
end
