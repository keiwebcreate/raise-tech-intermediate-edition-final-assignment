module Api
  # グループを作る・読む・変える・消す（group.md 7章）。判断はモデルとサービスに書き、ここは受け渡しだけにする
  class GroupsController < ApplicationController
    include GroupRendering
    include PostRendering
    include SentAttributes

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

    def update
      group = GroupEditor.call(owner: current_user, group_id: params[:id],
                               attributes: sent_attributes(:name, :description, :join_policy))
      render_group(group)
    end

    def destroy
      GroupDeletionService.call(owner: current_user, group_id: params[:id])
      head :no_content
    end

    def members
      memberships, next_cursor = GroupMemberList.call(user: current_user, group_id: params[:id],
                                                      cursor: params[:cursor])
      items = GroupMemberResource.new(memberships, params: user_list_params(memberships)).to_h
      render json: { items: items, nextCursor: next_cursor }
    end

    # 投稿やイベントを出せるグループ
    def postable
      render json: { items: GroupOptionResource.new(PostableGroups.call(user: current_user)).to_h }
    end

    # 400（目印の形）→ 404 → 409 の順に確かめる
    def posts
      position = PageCursor.decode(params[:cursor], t: :time, i: :id)
      render_posts(*TimelineQuery.by_group(viewer: current_user, group: readable_group, position: position))
    end

    # 400（目印の形）→ 404 → 409 の順に確かめる
    def events
      EventPage.read_cursor(params[:cursor])
      posts = Post.visible_to(current_user).where(group_id: readable_group.id)
      render_posts(*EventPage.sections(posts, cursor: params[:cursor]))
    end

    def join_requests
      memberships, next_cursor = GroupJoinRequestList.call(owner: current_user, group_id: params[:id],
                                                           cursor: params[:cursor])
      items = GroupJoinRequestResource.new(memberships, params: user_list_params(memberships)).to_h
      render json: { items: items, nextCursor: next_cursor }
    end

    private

    def readable_group
      ReadableGroup.find!(user: current_user, group_id: params[:id])
    end

    def render_posts(posts, next_cursor)
      render json: { items: PostResource.new(posts, params: post_resource_params(posts)).to_h,
                     nextCursor: next_cursor }
    end

    # 「参加中」は q を使わない
    def list_of(tab)
      return JoinedGroups.call(user: current_user, cursor: params[:cursor]) if tab == "joined"

      GroupSearch.call(query: params[:q], cursor: params[:cursor])
    end
  end
end
