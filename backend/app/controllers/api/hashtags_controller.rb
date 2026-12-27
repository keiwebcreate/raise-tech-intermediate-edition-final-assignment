module Api
  # ハッシュタグの API（hashtag.md 7章）。記録は投稿の API の中で行う
  class HashtagsController < ApplicationController
    include PostRendering

    wrap_parameters false

    def index
      hashtags = HashtagSearch.call(query: params[:q], viewer: current_user)
      render json: { items: HashtagResource.new(hashtags).to_h }
    end

    def posts
      position = PageCursor.decode(params[:cursor], t: :time, i: :id)
      items, next_cursor = HashtagPosts.call(user: current_user, name: params[:name], position: position)
      render json: { items: PostResource.new(items, params: post_resource_params(items)).to_h,
                     nextCursor: next_cursor }
    end
  end
end
