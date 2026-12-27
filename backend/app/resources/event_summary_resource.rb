# EventSummary（カードに出すイベント。detailed-design.md 3.4）。
# ★onlineUrl は書かない（一覧と同じクラスなので、漏れる道を作らない。N-25）。
# params は current_user と event_stats（EventStats）
class EventSummaryResource
  include Alba::Resource

  transform_keys :lower_camel
  attributes :title, :starts_at, :ends_at, :deadline_at, :location_type, :venue, :capacity
  # 渡し忘れたら、黙って 0 を返さずに失敗させる（fetch）
  attribute(:participant_count) { |event| stats.participant_count(event.id) }
  attribute(:waiting_count) { |event| stats.waiting_count(event.id) }
  attribute(:status) { |event| event.status_at(stats.now, stats.participant_count(event.id)) }
  attribute(:my_role) { |event| role_in(event) }
  attribute(:my_waiting_number) { |event| stats.my_waiting_number(event.id) }

  private

  def stats
    params.fetch(:event_stats)
  end

  # host（開催者）・participating・waiting。申し込んでいなければ nil
  def role_in(event)
    event.post.user_id == params[:current_user].id ? "host" : stats.my_status(event.id)
  end
end
