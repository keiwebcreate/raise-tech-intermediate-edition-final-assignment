module Api
  # 投稿のリポストの API（repost.md 7章）
  class RepostsController < ApplicationController
    wrap_parameters false

    def index
      # 読めない目印は、投稿があるかより先に 400（detailed-design.md 2.5）
      position = PageCursor.decode(params[:cursor], i: :id)
      users, next_cursor = RepostList.call(user: current_user, post_id: post_id, position: position)
      status = FollowStatus.for(viewer: current_user, user_ids: users.map(&:id))
      items = UserListItemResource.new(users, params: { viewer: current_user, follow_status: status }).to_h
      render json: { items: items, nextCursor: next_cursor }
    end

    def update
      RepostCreator.call(user: current_user, post_id: post_id)
      render_repost(reposted: true)
    end

    def destroy
      RepostRemover.call(user: current_user, post_id: post_id)
      render_repost(reposted: false)
    end

    private

    # URL の {id}。params[:id] は使わない（PostLikesController と同じ理由）
    def post_id
      request.path_parameters[:id]
    end

    # 数は、変えたあとに数え直したもの（画面はこの数に合わせる）
    def render_repost(reposted:)
      render json: { reposted: reposted, repostCount: Repost.where(post_id: post_id).count }
    end
  end
end
