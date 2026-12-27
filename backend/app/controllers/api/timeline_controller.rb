module Api
  # タイムラインの API（timeline.md 7章）
  class TimelineController < ApplicationController
    include PostRendering

    before_action :check_tab

    def index
      page = TimelineQuery.page(user: current_user, position: position(:cursor), tab: params[:tab])
      items = TimelineItemResource.new(page.posts, params: post_resource_params(page.posts)).to_h
      render json: { items: items, nextCursor: page.next_cursor, headCursor: page.head_cursor }
    end

    def new_count
      render json: { count: TimelineQuery.new_count(user: current_user, position: position(:since), tab: params[:tab]) }
    end

    private

    # 「グループ」は、その機能を作るまで断る
    def check_tab
      raise ApiError.bad_request unless [ nil, "all", "following" ].include?(params[:tab])
    end

    def position(name)
      PageCursor.decode(params[name], t: :time, i: :id)
    end
  end
end
