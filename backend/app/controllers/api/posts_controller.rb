module Api
  # 投稿の API（post.md 7.2）。判断はモデルとサービスに書き、ここは受け渡しだけにする
  class PostsController < ApplicationController
    include PostRendering
    include SentAttributes

    wrap_parameters false

    def create
      attributes = sent_attributes(:type, :content, :media, :book_id, :group_id, :event, :request_key)
      post = PostCreator.call(user: current_user, attributes: attributes)
      render_post(post, status: :created)
    end

    def show
      post = Post.visible_to(current_user).includes(:user, :book, :media, :event).find_by(id: params[:id])
      raise ApiError.post_not_found unless post

      status = FollowStatus.for(viewer: current_user, user_ids: [ post.user_id ])
      resource_params = post_resource_params([ post ]).merge(viewer: current_user, follow_status: status)
      resource_params[:participants_preview] = participants_preview(post.event) if post.event
      render json: PostDetailResource.new(post, params: resource_params).serialize
    end

    def update
      post = PostEditor.call(user: current_user, post_id: params[:id],
                             attributes: sent_attributes(:content, :media, :book_id, :event))
      render_post(post)
    end

    def destroy
      PostDeletionService.call(user: current_user, post_id: params[:id])
      head :no_content
    end

    private

    def render_post(post, status: :ok)
      render json: PostResource.new(post, params: post_resource_params([ post ])).serialize, status: status
    end
  end
end
