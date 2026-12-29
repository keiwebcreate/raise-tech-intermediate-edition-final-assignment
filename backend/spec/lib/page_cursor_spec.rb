require "rails_helper"

# 一覧の続きの目印（detailed-design.md 2.6）
RSpec.describe PageCursor do
  [ "2026-12-26T23:59:60.000000Z", "2026-12-26T24:00:00.000000Z",
    "2026-02-30T00:00:00.000000Z", "9999-12-31T23:59:60.000000Z" ].each do |value|
    it "実在しない日時（#{value}）は 400" do
      expect_bad_request { described_class.decode(encoded({ t: value }.to_json), t: :time) }
    end
  end

  def encoded(json)
    Base64.urlsafe_encode64(json, padding: false)
  end

  def expect_bad_request(&block)
    expect(&block).to raise_error(ApiError) { |error| expect(error.code).to eq("BAD_REQUEST") }
  end

  it "日時はマイクロ秒まで持ったまま往復できる" do
    time = Time.utc(2026, 12, 26, 5, 0, 0, 123_456)

    decoded = described_class.decode(described_class.encode(t: time, i: 42), t: :time, i: :id)

    expect(decoded[:t]).to eq(time)
    expect(decoded[:t].usec).to eq(123_456)
    expect(decoded[:i]).to eq(42)
  end

  it "日本時間の日時も UTC にそろえて入れる" do
    time = Time.utc(2026, 12, 26, 5, 0, 0, 1).in_time_zone("Asia/Tokyo")

    json = Base64.urlsafe_decode64(described_class.encode(t: time))

    expect(json).to eq(%({"t":"2026-12-26T05:00:00.000001Z"}))
  end

  it "目印がなければ nil" do
    expect(described_class.decode(nil, i: :id)).to be_nil
  end

  {
    "空の文字" => "",
    "Base64 でない文字" => "%%%",
    "JSON でない" => Base64.urlsafe_encode64("abc", padding: false),
    "配列" => Base64.urlsafe_encode64("[1]", padding: false),
    "項目が足りない" => Base64.urlsafe_encode64("{}", padding: false),
    "id が文字列" => Base64.urlsafe_encode64(%({"i":"1"}), padding: false),
    "id が 0" => Base64.urlsafe_encode64(%({"i":0}), padding: false),
    "id が負の数" => Base64.urlsafe_encode64(%({"i":-1}), padding: false),
    "id が大きすぎる" => Base64.urlsafe_encode64(%({"i":99999999999999999999}), padding: false),
    "長すぎる" => "a" * 1_000
  }.each do |label, cursor|
    it "読めない目印（#{label}）は 400" do
      expect_bad_request { described_class.decode(cursor, i: :id) }
    end
  end

  [ "2026-12-26", "2026-12-26T05:00:00Z", "2026-13-01T00:00:00.000000Z", "+99999-01-01T00:00:00.000000Z", 1 ].each do |value|
    it "日時の形でない（#{value.inspect}）は 400" do
      expect_bad_request { described_class.decode(encoded({ t: value }.to_json), t: :time) }
    end
  end

  it "区切り（section）は 1 と 2 だけを読む" do
    expect(described_class.decode(encoded(%({"s":1})), s: :section)).to eq(s: 1)
    expect(described_class.decode(encoded(%({"s":2})), s: :section)).to eq(s: 2)
  end

  [ 0, 3, "1", 1.0, nil ].each do |value|
    it "知らない区切り（#{value.inspect}）は 400" do
      expect_bad_request { described_class.decode(encoded({ s: value }.to_json), s: :section) }
    end
  end

  it "文字列でない cursor（配列・ハッシュ）は 400" do
    expect_bad_request { described_class.decode([ "a" ], i: :id) }
  end

  describe ".paginate" do
    it "20件までなら nextCursor は nil" do
      items, next_cursor = described_class.paginate((1..20).to_a) { |last| { i: last } }

      expect(items).to eq((1..20).to_a)
      expect(next_cursor).to be_nil
    end

    it "21件目があれば 20件を返し、20件目を目印にする" do
      items, next_cursor = described_class.paginate((1..21).to_a) { |last| { i: last } }

      expect(items).to eq((1..20).to_a)
      expect(described_class.decode(next_cursor, i: :id)).to eq(i: 20)
    end
  end

  describe "件数を指定した paginate（コメントは50件ずつ）" do
    def page(count)
      described_class.paginate((1..count).to_a, size: 50) { |last| { i: last } }
    end

    it "50件ちょうどなら nextCursor は nil" do
      expect(page(50)).to eq([ (1..50).to_a, nil ])
    end

    it "51件なら50件と、50件目の目印" do
      items, next_cursor = page(51)

      expect(items).to eq((1..50).to_a)
      expect(described_class.decode(next_cursor, i: :id)).to eq(i: 50)
    end
  end
end

RSpec.describe "PageCursor の種類（#112 受け渡し6）" do
  it "k がない古い目印は投稿の0として読む" do
    cursor = PageCursor.encode(i: 42)
    expect(PageCursor.decode(cursor, i: :id, k: :kind)).to eq(i: 42, k: 0)
  end

  [ 0, 1 ].each do |kind|
    it "整数 #{kind} を種類として往復する" do
      expect(PageCursor.decode(PageCursor.encode(k: kind), k: :kind)).to eq(k: kind)
    end
  end

  [ 2, -1, "1", nil, 1.0 ].each do |value|
    it "k=#{value.inspect} は400" do
      expect { PageCursor.decode(PageCursor.encode(k: value), k: :kind) }
        .to raise_error(ApiError) { |error| expect(error.code).to eq("BAD_REQUEST") }
    end
  end
end
