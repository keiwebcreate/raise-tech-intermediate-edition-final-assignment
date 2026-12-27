module Api
  # 投稿の API（post.md 7.2）。判断はモデルとサービスに書き、ここは受け渡しだけにする
  class PostsController < ApplicationController
    include PostRendering

    wrap_parameters false

    def create
      post = PostCreator.call(user: current_user,
                              attributes: sent_attributes(:type, :content, :media, :book_id, :group_id))
      render_post(post, status: :created)
    end

    def show
      post = Post.visible_to(current_user).includes(:user, :book, :media).find_by(id: params[:id])
      raise ApiError.post_not_found unless post

      status = FollowStatus.for(viewer: current_user, user_ids: [ post.user_id ])
      resource_params = post_resource_params([ post ]).merge(viewer: current_user, follow_status: status)
      render json: PostDetailResource.new(post, params: resource_params).serialize
    end

    def update
      post = PostEditor.call(user: current_user, post_id: params[:id],
                             attributes: sent_attributes(:content, :media, :book_id))
      render_post(post)
    end

    def destroy
      PostDeletionService.call(user: current_user, post_id: params[:id])
      head :no_content
    end

    private

    # 送られた項目だけを、型を変えずに取り出す。params.permit は違う型（配列など）を黙って落とし、
    # 「送られていない」と区別できなくなるので使わない。型の確かめはサービスで行う（決めた項目しか渡さない）
    def sent_attributes(*names)
      params.to_unsafe_h.symbolize_keys.slice(*names)
    end

    def render_post(post, status: :ok)
      render json: PostResource.new(post, params: post_resource_params([ post ])).serialize, status: status
    end
  end
end
