module Api
  # タイムラインの API（timeline.md 7章）
  class TimelineController < ApplicationController
    before_action :check_tab

    def index
      page = TimelineQuery.page(user: current_user, position: position(:cursor))
      items = TimelineItemResource.new(page.posts, params: { current_user: current_user }).to_h
      render json: { items: items, nextCursor: page.next_cursor, headCursor: page.head_cursor }
    end

    def new_count
      render json: { count: TimelineQuery.new_count(user: current_user, position: position(:since)) }
    end

    private

    # 「フォロー中」「グループ」は、それぞれの機能を作るまで断る
    def check_tab
      raise ApiError.bad_request unless [ nil, "all" ].include?(params[:tab])
    end

    def position(name)
      PageCursor.decode(params[name], t: :time, i: :id)
    end
  end
end
