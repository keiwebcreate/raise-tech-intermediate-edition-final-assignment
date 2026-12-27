# イベントの参加者の一覧（event.md 4.9、detailed-design.md 3.7）
class EventParticipantList
  # キャンセル待ちには上限がないので、名前を返すのは先頭だけ（人数は waiting_count）
  WAITING_LIMIT = 100

  # host・participants は User、waiting は User の並び（開催者でない人には nil）
  Result = Data.define(:host, :participants, :waiting_count, :waiting) do
    # 返事に出す人の id
    def user_ids
      [ host, *participants, *waiting ].map(&:id)
    end
  end

  def self.call(viewer:, event:)
    host = event.post.user
    rows = event.event_participations.applied_order.includes(:user)
    waiting = rows.where(status: "waiting")

    Result.new(host: host,
               participants: rows.where(status: "participating").map(&:user),
               waiting_count: waiting.count,
               # ★開催者でない人への返事には、名前を読み込みもしない（N-25）
               waiting: (waiting.limit(WAITING_LIMIT).map(&:user) if viewer.id == host.id))
  end
end
