# 一覧の続きの目印（detailed-design.md 2.6）。JSON を Base64url にしたもの。画面は中身を読まない・作らない
module PageCursor
  PAGE_SIZE = 20
  # 1件多く読んで、次があるかを見る
  FETCH_SIZE = PAGE_SIZE + 1
  MAX_LENGTH = 500
  # DB の bigint の上限。これより大きい数は、DB に渡すと失敗する
  MAX_ID = 2**63 - 1
  TIME_FORMAT = /\A\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z\z/

  # 日時は UTC のマイクロ秒まで入れる（ミリ秒で切ると、次のページで抜ける行が出る）
  def self.encode(values)
    data = values.transform_values { |value| value.respond_to?(:getutc) ? value.getutc.iso8601(6) : value }
    Base64.urlsafe_encode64(data.to_json, padding: false)
  end

  # fields は読み取る項目と型（{ t: :time, i: :id }）。cursor がなければ nil。
  # 読めない・型が違う・大きすぎるものは 400
  def self.decode(cursor, fields)
    return nil if cursor.nil?
    raise ApiError.bad_request unless cursor.is_a?(String) && cursor.length.between?(1, MAX_LENGTH)

    data = JSON.parse(Base64.urlsafe_decode64(cursor))
    raise ApiError.bad_request unless data.is_a?(Hash)

    fields.to_h do |name, type|
      # 種類（k）のない目印は、投稿だけだったころの形なので、投稿（0）とみなす
      next [ name, 0 ] if type == :kind && !data.key?(name.to_s)

      [ name, read(data[name.to_s], type) ]
    end
  rescue ArgumentError, EncodingError, JSON::ParserError
    raise ApiError.bad_request
  end

  # rows は size より1件多くまで読んだもの。[ 返す size 件, nextCursor ] を返す。
  # ブロックには返す最後の行が渡るので、目印に入れる値を返す
  def self.paginate(rows, size: PAGE_SIZE)
    items = rows.first(size)
    next_cursor = rows.size > size ? encode(yield(items.last)) : nil
    [ items, next_cursor ]
  end

  def self.read(value, type)
    case type
    when :id
      return value if value.is_a?(Integer) && value.between?(1, MAX_ID)
    when :time
      if value.is_a?(String) && TIME_FORMAT.match?(value)
        # 実在しない日時（60秒・24時・2月30日）は、Time が別の日時に直すので、元の文字と同じかを確かめる
        # （9999年の60秒は西暦10000年になり、DB で失敗する）
        time = Time.iso8601(value)
        return time if time.iso8601(6) == value
      end
    when :kind
      # タイムラインの行の種類（0 は投稿、1 はリポスト）
      return value if value.is_a?(Integer) && value.between?(0, 1)
    when :section
      # 2つの区切りがある一覧の、どちらの区切りか（detailed-design.md 2.6）
      return value if value.is_a?(Integer) && value.between?(1, 2)
    end
    raise ApiError.bad_request
  end
  private_class_method :read
end
