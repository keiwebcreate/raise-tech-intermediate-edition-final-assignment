# 送られたイベントの項目の型を確かめて、Event に入れる（event.md 7.1）。まだ保存しない。
# 違う型の値は nil にする（モデルが項目ごとの文言にする。数は AR が文字に変えてしまう）。決めた項目だけを読む
module EventInput
  # 時差の付いた ISO 8601 だけ。時差がないものを UTC と読むと、日本時間と9時間ずれる。
  # 25時などは Time が次の日にずらして読むので、時刻の範囲もここで見る
  DATE_TIME_FORMAT =
    /\A(\d{4})-(\d{2})-(\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)\z/

  # 読む項目と、値の読み方。ここにない項目（canceled_at など）は使わない
  FIELDS = {
    "title" => :text, "starts_at" => :time, "ends_at" => :time, "location_type" => :text,
    "venue" => :text, "online_url" => :text, "capacity" => :integer, "deadline_at" => :time
  }.freeze

  def self.build(value)
    Event.new.tap { |event| assign(event, value) }
  end

  # 送られたキーの項目だけを event に入れる（変更では、送らなかった項目はそのまま）
  def self.assign(event, value)
    sent = value.is_a?(Hash) ? value.stringify_keys : {}
    FIELDS.each { |name, type| event[name] = send(type, sent[name]) if sent.key?(name) }

    # 使わないほうの場所は保存しない
    case event.location_type
    when "online" then event.venue = nil
    when "venue" then event.online_url = nil
    end
  end

  # イベントの誤りを、本文の誤りと一緒に1回で返せるように、event.starts_at のような名前で post に写す
  def self.add_errors(post, event)
    event.validate
    event.errors.each { |error| post.errors.add(:"event.#{error.attribute}", error.message) }
  end

  def self.text(value)
    value if value.is_a?(String)
  end

  def self.integer(value)
    value if value.is_a?(Integer)
  end

  # ない日（2月30日）は、Time が次の月にずらしてしまうので、先に断る
  def self.time(value)
    match = value.is_a?(String) && DATE_TIME_FORMAT.match(value)
    return unless match && Date.valid_date?(match[1].to_i, match[2].to_i, match[3].to_i)

    Time.iso8601(value)
  end
  private_class_method :text, :time, :integer
end
