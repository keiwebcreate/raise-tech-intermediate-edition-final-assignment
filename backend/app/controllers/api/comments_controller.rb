module Api
  # コメント・返信の API（comment.md 7章）。判断はモデルとサービスに書き、ここは受け渡しだけにする
  class CommentsController < ApplicationController
    wrap_parameters false

    def index
      # 読めない目印は、投稿があるかより先に 400（detailed-design.md 2.5）
      position = PageCursor.decode(params[:cursor], t: :time, i: :id)
      render_list(*CommentList.top(user: current_user, post_id: url_id, position: position))
    end

    def replies
      position = PageCursor.decode(params[:cursor], t: :time, i: :id)
      render_list(*CommentList.replies(user: current_user, comment_id: url_id, position: position))
    end

    def create
      # 型を変えずに取り出す（params.permit は違う型を黙って落とす）
      attributes = params.to_unsafe_h.symbolize_keys.slice(:content, :parent_comment_id, :request_key)
      comment = CommentCreator.call(user: current_user, post_id: url_id, attributes: attributes)
      render json: resources([ comment ]).to_h.first, status: :created
    end

    def destroy
      CommentRemover.call(user: current_user, comment_id: url_id)
      head :no_content
    end

    private

    # URL の {id}。params[:id] は、問い合わせや本文の「Id」で配列などに上書きできるので使わない
    def url_id
      request.path_parameters[:id]
    end

    def render_list(comments, next_cursor)
      render json: { items: resources(comments).to_h, nextCursor: next_cursor }
    end

    # 返すコメントの並びに要るものを、まとめて読んでおく
    def resources(comments)
      CommentResource.new(comments, params: {
        viewer: current_user,
        follow_status: FollowStatus.for(viewer: current_user, user_ids: comments.map(&:user_id)),
        stats: CommentStats.for(viewer: current_user, comment_ids: comments.map(&:id))
      })
    end
  end
end
