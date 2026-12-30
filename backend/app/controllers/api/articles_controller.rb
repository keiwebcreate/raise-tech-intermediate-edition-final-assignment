module Api
  # 記事の API（article.md 7.2）。公開と編集だけ（読む・消すは投稿の API）。判断はサービスに書く
  class ArticlesController < ApplicationController
    include PostRendering
    include SentAttributes

    wrap_parameters false

    def create
      attributes = sent_attributes(:title, :header_image_key, :blocks, :group_id, :book_id, :draft_id, :request_key)
      post = ArticleCreator.call(user: current_user, attributes: attributes)
      render_post(post, status: :created)
    end

    def update
      post = ArticleEditor.call(user: current_user, post_id: params[:id],
                                attributes: sent_attributes(:title, :header_image_key, :blocks, :book_id))
      render_post(post)
    end
  end
end
