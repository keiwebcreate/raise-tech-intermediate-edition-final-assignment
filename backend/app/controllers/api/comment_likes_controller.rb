module Api
  # コメントのいいねの API（like.md 7章）
  class CommentLikesController < ApplicationController
    wrap_parameters false

    def index
      # 読めない目印は、コメントがあるかより先に 400（detailed-design.md 2.5）
      position = PageCursor.decode(params[:cursor], i: :id)
      users, next_cursor = CommentLikeList.call(user: current_user, comment_id: comment_id, position: position)
      status = FollowStatus.for(viewer: current_user, user_ids: users.map(&:id))
      items = UserListItemResource.new(users, params: { viewer: current_user, follow_status: status }).to_h
      render json: { items: items, nextCursor: next_cursor }
    end

    def update
      CommentLikeCreator.call(user: current_user, comment_id: comment_id)
      render_like(liked: true)
    end

    def destroy
      CommentLikeRemover.call(user: current_user, comment_id: comment_id)
      render_like(liked: false)
    end

    private

    # URL の {id}。params[:id] は「Id」で配列などに上書きできるので使わない（post_likes_controller.rb と同じ）
    def comment_id
      request.path_parameters[:id]
    end

    # 数は、変えたあとに数え直したもの（画面はこの数に合わせる）
    def render_like(liked:)
      render json: { liked: liked, likeCount: CommentLike.where(comment_id: comment_id).count }
    end
  end
end
