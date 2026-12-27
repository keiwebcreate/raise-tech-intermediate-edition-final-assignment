module Api
  # イベントの申し込みと取り消し（event.md 7.2）。判断はサービスに書き、ここは受け渡しだけにする
  class EventParticipationsController < ApplicationController
    include PostRendering
    include EventRendering

    wrap_parameters false

    def update
      event = find_event
      EventParticipationService.apply(event_id: event.id, user: current_user)
      render_event
    end

    def destroy
      event = find_event
      EventParticipationService.cancel(event_id: event.id, user: current_user)
      render_event
    end
  end
end
