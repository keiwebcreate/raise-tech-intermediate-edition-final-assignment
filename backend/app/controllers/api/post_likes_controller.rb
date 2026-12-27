module Api
  # 投稿のいいねの API（like.md 7章）
  class PostLikesController < ApplicationController
    wrap_parameters false

    def index
      # 読めない目印は、投稿があるかより先に 400（detailed-design.md 2.5）
      position = PageCursor.decode(params[:cursor], i: :id)
      users, next_cursor = PostLikeList.call(user: current_user, post_id: post_id, position: position)
      status = FollowStatus.for(viewer: current_user, user_ids: users.map(&:id))
      items = UserListItemResource.new(users, params: { viewer: current_user, follow_status: status }).to_h
      render json: { items: items, nextCursor: next_cursor }
    end

    def update
      PostLikeCreator.call(user: current_user, post_id: post_id)
      render_like(liked: true)
    end

    def destroy
      PostLikeRemover.call(user: current_user, post_id: post_id)
      render_like(liked: false)
    end

    private

    # URL の {id}。params[:id] は、問い合わせや本文の「Id」で配列などに上書きできる（underscore_params_keys が id に直す）ので使わない。
    # 使うと、確かめた投稿とは違う投稿まで数えてしまう
    def post_id
      request.path_parameters[:id]
    end

    # 数は、変えたあとに数え直したもの（画面はこの数に合わせる）
    def render_like(liked:)
      render json: { liked: liked, likeCount: PostLike.where(post_id: post_id).count }
    end
  end
end
