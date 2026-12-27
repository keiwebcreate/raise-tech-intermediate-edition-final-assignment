require "rails_helper"

# 送られたイベントの項目の型を確かめて、Event を作る（event.md 7.1）
RSpec.describe EventInput do
  let(:sent) do
    { "title" => "読書会", "starts_at" => "2027-01-10T14:00:00+09:00", "ends_at" => "2027-01-10T16:00:00+09:00",
      "location_type" => "venue", "venue" => "渋谷の会議室", "capacity" => 6,
      "deadline_at" => "2027-01-09T23:55:00+09:00" }
  end

  def build(**overrides)
    described_class.build(sent.merge(overrides.stringify_keys))
  end

  it "保存していない Event を作る" do
    event = build

    expect(event).to be_new_record
    expect(event).to have_attributes(
      title: "読書会", location_type: "venue", venue: "渋谷の会議室", online_url: nil, capacity: 6,
      starts_at: Time.utc(2027, 1, 10, 5), ends_at: Time.utc(2027, 1, 10, 7), deadline_at: Time.utc(2027, 1, 9, 14, 55),
      canceled_at: nil, post_id: nil
    )
  end

  it "キーが記号でも読む" do
    expect(described_class.build(sent.symbolize_keys).title).to eq("読書会")
  end

  it "時差が +09:00 と Z の書き方は、同じ時刻になる" do
    expect(build(starts_at: "2027-01-10T05:00:00Z").starts_at).to eq(build.starts_at)
    expect(build(starts_at: "2027-01-10T05:00:00.000Z").starts_at).to eq(build.starts_at)
  end

  it "時差の付いた ISO 8601 の文字でない日時は nil" do
    [ "2027-01-10T14:00:00", "2027-01-10", "2027/01/10 14:00+09:00", "2027-02-30T14:00:00+09:00",
      "2027-13-01T14:00:00+09:00", "2027-01-10T25:00:00+09:00", "2027-01-10T14:00:00+09:00\n", " ", "",
      1_800_000_000, true, [ "2027-01-10T14:00:00+09:00" ], nil ].each do |value|
      expect(build(starts_at: value).starts_at).to be_nil, value.inspect
    end
  end

  it "文字の項目は文字だけ" do
    [ 1, true, [ "a" ], { "a" => "b" } ].each do |value|
      event = build(title: value, location_type: value, venue: value, online_url: value)

      expect([ event.title, event.location_type, event.venue, event.online_url ]).to all(be_nil), value.inspect
    end
  end

  it "定員は整数だけ" do
    [ "6", 6.5, 6.0, true, [ 6 ] ].each do |value|
      expect(build(capacity: value).capacity).to be_nil, value.inspect
    end
  end

  it "使わないほうの場所は持たない" do
    expect(build(online_url: "https://example.com").online_url).to be_nil
    expect(build(location_type: "online", online_url: "https://example.com").venue).to be_nil
  end

  it "決めた項目だけを読む" do
    event = build(canceled_at: "2027-01-01T00:00:00Z", post_id: 1, id: 5)

    expect([ event.canceled_at, event.post_id, event.id ]).to all(be_nil)
  end

  it "ハッシュでなければ、空の入力と同じ" do
    [ nil, "a", 1, [ sent ] ].each do |value|
      event = described_class.build(value)

      expect([ event.title, event.starts_at, event.capacity ]).to all(be_nil), value.inspect
    end
  end

  describe ".assign（イベントの変更）" do
    let(:event) { described_class.build(sent) }

    def assign(value)
      described_class.assign(event, value)
      event
    end

    it "送ったキーの項目だけを変える" do
      expect(assign({ "title" => "勉強会" })).to have_attributes(
        title: "勉強会", venue: "渋谷の会議室", capacity: 6, starts_at: Time.utc(2027, 1, 10, 5)
      )
    end

    it "送ったキーの型が違えば nil にする" do
      expect(assign({ "title" => 1, "capacity" => "8" })).to have_attributes(title: nil, capacity: nil)
    end

    it "場所の種類を変えると、使わなくなったほうの場所は消える" do
      expect(assign({ "location_type" => "online", "online_url" => "https://example.com/a" }))
        .to have_attributes(location_type: "online", venue: nil, online_url: "https://example.com/a")
      expect(assign({ "location_type" => "venue", "venue" => "図書館" }))
        .to have_attributes(location_type: "venue", venue: "図書館", online_url: nil)
    end

    it "使わないほうの場所は、種類を送らなくても入れない" do
      expect(assign({ "online_url" => "https://example.com" }).online_url).to be_nil
    end

    it "ハッシュでなければ何も変えない" do
      [ nil, "a", 1, [ sent ] ].each do |value|
        expect(assign(value).title).to eq("読書会"), value.inspect
      end
    end
  end
end
