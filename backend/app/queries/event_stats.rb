# 並んでいるイベントの、人数と「見ている人の立場」をまとめて読む。イベントの数によらず SQL は3回まで（N+1 を起こさない）。
# now は、状態（募集中・締め切りなど）を決める時刻で、返事の中でそろえる
class EventStats
  # 待っている自分の行から、同じイベントの「自分より前（自分を含む）の待ち」をつなぐ。数えると、そのまま「○番目」になる
  AHEAD = <<~SQL.squish.freeze
    JOIN event_participations ahead ON ahead.event_id = event_participations.event_id AND ahead.status = 'waiting'
     AND (ahead.created_at < event_participations.created_at
          OR (ahead.created_at = event_participations.created_at AND ahead.id <= event_participations.id))
  SQL

  def self.for(viewer:, events:)
    ids = events.map(&:id)
    return new(counts: {}, statuses: {}, waiting_numbers: {}) if ids.empty?

    counts = EventParticipation.where(event_id: ids).group(:event_id, :status).count
    statuses = EventParticipation.where(event_id: ids, user_id: viewer.id).pluck(:event_id, :status).to_h
    new(counts: counts, statuses: statuses, waiting_numbers: waiting_numbers(viewer, statuses))
  end

  # 待っているイベントがあるときだけ読む
  def self.waiting_numbers(viewer, statuses)
    ids = statuses.select { |_, status| status == "waiting" }.keys
    return {} if ids.empty?

    EventParticipation.joins(AHEAD).where(event_id: ids, user_id: viewer.id).group(:event_id).count
  end
  private_class_method :waiting_numbers

  attr_reader :now

  def initialize(counts:, statuses:, waiting_numbers:)
    @counts = counts
    @statuses = statuses
    @waiting_numbers = waiting_numbers
    @now = Time.current
  end

  def participant_count(event_id)
    @counts.fetch([ event_id, "participating" ], 0)
  end

  def waiting_count(event_id)
    @counts.fetch([ event_id, "waiting" ], 0)
  end

  # participating・waiting。申し込んでいなければ nil
  def my_status(event_id)
    @statuses[event_id]
  end

  def my_waiting_number(event_id)
    @waiting_numbers[event_id]
  end
end
