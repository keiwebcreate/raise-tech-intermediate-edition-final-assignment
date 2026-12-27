module Api
  # グループを作る・読む（group.md 7章）。判断はモデルとサービスに書き、ここは受け渡しだけにする
  class GroupsController < ApplicationController
    include GroupRendering

    TABS = %w[joined explore].freeze

    wrap_parameters false

    def index
      tab = params.key?(:tab) ? params[:tab] : "joined"
      raise ApiError.bad_request unless TABS.include?(tab)

      groups, next_cursor = list_of(tab)
      render json: { items: group_json(groups), nextCursor: next_cursor }
    end

    def show
      group = Group.includes(:owner).find_by(id: params[:id]) or raise ApiError.group_not_found
      render_group(group)
    end

    def create
      attributes = params.permit(:name, :description, :join_policy).to_h.symbolize_keys
      render_group(GroupCreator.call(user: current_user, attributes: attributes), status: :created)
    end

    def members
      memberships, next_cursor = GroupMemberList.call(user: current_user, group_id: params[:id],
                                                      cursor: params[:cursor])
      items = GroupMemberResource.new(memberships, params: user_list_params(memberships)).to_h
      render json: { items: items, nextCursor: next_cursor }
    end

    def join_requests
      memberships, next_cursor = GroupJoinRequestList.call(owner: current_user, group_id: params[:id],
                                                           cursor: params[:cursor])
      items = GroupJoinRequestResource.new(memberships, params: user_list_params(memberships)).to_h
      render json: { items: items, nextCursor: next_cursor }
    end

    private

    # 「参加中」は q を使わない
    def list_of(tab)
      return JoinedGroups.call(user: current_user, cursor: params[:cursor]) if tab == "joined"

      GroupSearch.call(query: params[:q], cursor: params[:cursor])
    end
  end
end
