# 送られたイベントの項目の型を確かめて、Event を作る（event.md 7.1）。まだ保存しない。
# 違う型の値は nil にする（モデルが項目ごとの文言にする。数は AR が文字に変えてしまう）。決めた項目だけを読む
module EventInput
  # 時差の付いた ISO 8601 だけ。時差がないものを UTC と読むと、日本時間と9時間ずれる。
  # 25時などは Time が次の日にずらして読むので、時刻の範囲もここで見る
  DATE_TIME_FORMAT =
    /\A(\d{4})-(\d{2})-(\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)\z/

  def self.build(value)
    sent = value.is_a?(Hash) ? value.stringify_keys : {}
    location_type = text(sent["location_type"])

    Event.new(
      title: text(sent["title"]),
      starts_at: time(sent["starts_at"]),
      ends_at: time(sent["ends_at"]),
      location_type: location_type,
      # 使わないほうの場所は保存しない
      venue: (text(sent["venue"]) unless location_type == "online"),
      online_url: (text(sent["online_url"]) unless location_type == "venue"),
      capacity: (sent["capacity"] if sent["capacity"].is_a?(Integer)),
      deadline_at: time(sent["deadline_at"])
    )
  end

  def self.text(value)
    value if value.is_a?(String)
  end

  # ない日（2月30日）は、Time が次の月にずらしてしまうので、先に断る
  def self.time(value)
    match = value.is_a?(String) && DATE_TIME_FORMAT.match(value)
    return unless match && Date.valid_date?(match[1].to_i, match[2].to_i, match[3].to_i)

    Time.iso8601(value)
  end
  private_class_method :text, :time
end
