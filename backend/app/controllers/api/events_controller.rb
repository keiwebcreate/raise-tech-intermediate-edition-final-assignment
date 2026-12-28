module Api
  # イベントの中止・参加者の一覧・複製の元・自分のイベント（event.md 7.2）。判断はサービスに書き、ここは受け渡しだけにする
  class EventsController < ApplicationController
    include PostRendering
    include EventRendering

    wrap_parameters false

    def index
      tab = params.key?(:tab) ? params[:tab] : "upcoming"
      raise ApiError.bad_request unless MyEvents::TABS.include?(tab)

      posts, next_cursor = MyEvents.call(user: current_user, tab: tab, cursor: params[:cursor])
      render json: { items: PostResource.new(posts, params: post_resource_params(posts)).to_h,
                     nextCursor: next_cursor }
    end

    def participants
      list = EventParticipantList.call(viewer: current_user, event: find_event)
      status = FollowStatus.for(viewer: current_user, user_ids: list.user_ids)
      params = { viewer: current_user, follow_status: status }
      render json: EventParticipantsResource.new(list, params: params).serialize
    end

    def cancellation
      event = find_event
      EventParticipationService.call_off(event_id: event.id, host: current_user)
      render_event
    end

    # ★find_event は使わない（見てよい、ほかの人のイベントまで読むため）。本人のものかはサービスが確かめる
    def copy
      result = EventCopy.call(host: current_user, post_id: params[:id])
      render json: EventCopyResource.new(result).serialize
    end
  end
end
