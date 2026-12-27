module Api
  # イベントの中止（event.md 7.2）。判断はサービスに書き、ここは受け渡しだけにする
  class EventsController < ApplicationController
    include PostRendering
    include EventRendering

    wrap_parameters false

    def cancellation
      event = find_event
      EventParticipationService.call_off(event_id: event.id, host: current_user)
      render_event
    end
  end
end
