module Api
  # 通知の API（notification.md 7章）。どれも、自分あての通知だけを扱う
  class NotificationsController < ApplicationController
    wrap_parameters false

    # 未読の数は、ここまで数えたらやめる（画面は100以上を「99+」と出すので足りる）
    UNREAD_COUNT_LIMIT = 100

    def index
      notifications, next_cursor = NotificationList.call(user: current_user, cursor: params[:cursor])
      items = NotificationResource.new(notifications, params: { post_types: post_types(notifications) }).to_h
      render json: { items: items, nextCursor: next_cursor }
    end

    def unread_count
      unread = Notification.where(recipient_id: current_user.id, read_at: nil).recent(Time.current)
      render json: { count: unread.limit(UNREAD_COUNT_LIMIT).count }
    end

    def read
      render json: { readAt: NotificationReader.call(user: current_user, until_id: params[:until_id]) }
    end

    private

    # ページの中の投稿のうち、今も見られるものの id と種類（1回の SQL）
    def post_types(notifications)
      Post.visible_to(current_user).where(id: notifications.filter_map(&:post_id)).pluck(:id, :post_type).to_h
    end
  end
end
