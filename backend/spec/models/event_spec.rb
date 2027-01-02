require "rails_helper"

# イベント（event.md 3章・3.1・7.2）
RSpec.describe Event do
  let(:now) { Time.utc(2027, 1, 1, 0, 0, 0) }

  around { |example| travel_to(now) { example.run } }

  def build_event(**attributes)
    build(:event, **attributes)
  end

  def errors_of(attribute, **attributes)
    event = build_event(**attributes)
    event.validate
    event.errors[attribute]
  end

  it "ファクトリーの会場とオンラインは正しい" do
    expect(build_event).to be_valid
    expect(build(:event, :online)).to be_valid
  end

  describe "題名" do
    it "前後の空白を取る" do
      expect(build_event(title: "　読書会\n").title).to eq("読書会")
    end

    it "1〜50文字" do
      expect(errors_of(:title, title: "あ" * 50)).to be_empty
      expect(errors_of(:title, title: "📚" * 50)).to be_empty
      expect(errors_of(:title, title: "あ" * 51)).to eq([ "題名は50文字以内で入力してください" ])
      [ nil, "", " 　" ].each do |value|
        expect(errors_of(:title, title: value)).to eq([ "題名を入力してください" ]), value.inspect
      end
    end
  end

  describe "開始日時" do
    def start_errors(starts_at)
      errors_of(:starts_at, starts_at: starts_at, ends_at: starts_at && (starts_at + 1.hour), deadline_at: starts_at)
    end

    it "空は入力してください" do
      expect(start_errors(nil)).to eq([ "開始日時を入力してください" ])
    end

    it "今より後" do
      expect(start_errors(now)).to eq([ "開始日時は今より後にしてください" ])
      expect(start_errors(now - 5.minutes)).to eq([ "開始日時は今より後にしてください" ])
      expect(start_errors(now + 5.minutes)).to be_empty
    end

    it "1年以内" do
      expect(start_errors(now + 1.year)).to be_empty
      expect(start_errors(now + 1.year + 5.minutes)).to eq([ "開始日時は1年以内にしてください" ])
    end

    it "5分きざみ（秒も0）" do
      [ now + 1.second, now + 1.day + 1.minute, now + 1.day + 1.second, now + 1.day + 0.5.seconds ].each do |value|
        expect(start_errors(value)).to eq([ "開始日時は5分きざみにしてください" ]), value.iso8601(6)
      end
    end

    it "保存してある値を変えなければ、過ぎていても確かめない" do
      event = create(:event, :ongoing)
      event.title = "新しい題名"

      expect(event).to be_valid
    end
  end

  describe "終了日時" do
    let(:starts_at) { now + 1.day }

    def end_errors(ends_at)
      errors_of(:ends_at, starts_at: starts_at, ends_at: ends_at, deadline_at: starts_at)
    end

    it "空は入力してください" do
      expect(end_errors(nil)).to eq([ "終了日時を入力してください" ])
    end

    it "開始より後" do
      expect(end_errors(starts_at)).to eq([ "終了日時は開始日時より後にしてください" ])
      expect(end_errors(starts_at + 1.second)).to be_empty
    end

    it "開始から7日以内" do
      expect(end_errors(starts_at + 7.days)).to be_empty
      expect(end_errors(starts_at + 7.days + 1.second)).to eq([ "終了日時は開始から7日以内にしてください" ])
    end

    it "開始が空なら比べない" do
      expect(errors_of(:ends_at, starts_at: nil, ends_at: now, deadline_at: now + 1.day)).to be_empty
    end
  end

  describe "場所" do
    it "会場とオンラインを location_type の文字列 enum に定義する" do
      expect(described_class.defined_enums["location_type"]).to eq("venue" => "venue", "online" => "online")
    end

    it "会場かオンラインのどちらか" do
      [ nil, "", "hybrid" ].each do |value|
        expect(errors_of(:location_type, location_type: value))
          .to eq([ "会場かオンラインを選んでください" ]), value.inspect
      end
    end

    it "題名と場所の種類が両方無効なら題名のエラーが先に来る" do
      event = build_event(title: "", location_type: "hybrid")

      event.validate

      expect(event.errors.attribute_names & %i[title location_type]).to eq(%i[title location_type])
    end

    it "会場は1〜100文字" do
      expect(errors_of(:venue, venue: "あ" * 100)).to be_empty
      expect(errors_of(:venue, venue: "あ" * 101)).to eq([ "会場は100文字以内で入力してください" ])
      [ nil, " 　" ].each do |value|
        expect(errors_of(:venue, venue: value)).to eq([ "会場を入力してください" ]), value.inspect
      end
    end

    def url_errors(url)
      errors_of(:online_url, location_type: "online", venue: nil, online_url: url)
    end

    it "URL は https:// で始まる形" do
      [ nil, "", "http://example.com", "javascript:alert(1)", "https://", "https:///path", "https://?q=1",
        "https://exa mple.com", "https://example.com/a b", "https://example.com/\u0000", "HTTPS://example.com",
        "ftp://https://example.com" ].each do |value|
        expect(url_errors(value)).to eq([ "https:// で始まる URL を入力してください" ]), value.inspect
      end
      expect(url_errors("  https://example.com/a?b=1#c ")).to be_empty
    end

    it "URL は500文字まで" do
      base = "https://example.com/"
      expect(url_errors(base + "a" * (500 - base.length))).to be_empty
      expect(url_errors(base + "a" * (501 - base.length))).to eq([ "URL は500文字以内で入力してください" ])
    end

    it "使わないほうは確かめない" do
      expect(errors_of(:online_url, online_url: nil)).to be_empty
      expect(errors_of(:venue, location_type: "online", venue: nil, online_url: "https://example.com")).to be_empty
    end
  end

  describe "定員" do
    it "2〜100人" do
      expect(errors_of(:capacity, capacity: 2)).to be_empty
      expect(errors_of(:capacity, capacity: 100)).to be_empty
      [ nil, 1, 101, -3, 2**64 ].each do |value|
        expect(errors_of(:capacity, capacity: value)).to eq([ "定員は2〜100人で入力してください" ]), value.inspect
      end
    end
  end

  describe "締め切り" do
    let(:starts_at) { now + 1.day }

    def deadline_errors(deadline_at)
      errors_of(:deadline_at, starts_at: starts_at, ends_at: starts_at + 1.hour, deadline_at: deadline_at)
    end

    it "空は入力してください" do
      expect(deadline_errors(nil)).to eq([ "締め切りを入力してください" ])
    end

    it "今より後で、開始日時まで" do
      message = [ "締め切りは今より後で、開始日時までにしてください" ]
      expect(deadline_errors(now)).to eq(message)
      expect(deadline_errors(now + 1.second)).to be_empty
      expect(deadline_errors(starts_at)).to be_empty
      expect(deadline_errors(starts_at + 1.second)).to eq(message)
    end

    it "値を変えなければ、過ぎていてもよい。開始より後にはできない" do
      event = create(:event, :closed)
      event.title = "新しい題名"
      expect(event).to be_valid

      event.starts_at = event.deadline_at - 5.minutes
      event.validate
      expect(event.errors[:deadline_at]).to eq([ "締め切りは今より後で、開始日時までにしてください" ])
    end
  end

  describe "状態（3.1 の順）" do
    let(:event) do
      build_event(starts_at: now + 1.day, ends_at: now + 1.day + 2.hours, deadline_at: now + 1.hour, capacity: 3)
    end

    it "募集中と満席" do
      expect(event.status_at(now, 0)).to eq("open")
      expect(event.status_at(now, 2)).to eq("open")
      expect(event.status_at(now, 3)).to eq("full")
    end

    it "締め切り・開催中・終了は、ちょうどの時刻から" do
      expect(event.status_at(event.deadline_at - 1.second, 0)).to eq("open")
      expect(event.status_at(event.deadline_at, 3)).to eq("closed")
      expect(event.status_at(event.starts_at - 1.second, 0)).to eq("closed")
      expect(event.status_at(event.starts_at, 0)).to eq("ongoing")
      expect(event.status_at(event.ends_at - 1.second, 0)).to eq("ongoing")
      expect(event.status_at(event.ends_at, 0)).to eq("ended")
    end

    it "中止がいちばん先" do
      event.canceled_at = now

      expect(event.status_at(event.ends_at, 3)).to eq("canceled")
    end

    it "closed? と started? はちょうどの時刻から" do
      expect(event.closed?(event.deadline_at - 1.second)).to be(false)
      expect(event.closed?(event.deadline_at)).to be(true)
      expect(event.started?(event.starts_at - 1.second)).to be(false)
      expect(event.started?(event.starts_at)).to be(true)
    end
  end

  describe "#ended?" do
    it "終了のちょうどから true" do
      event = build_event

      expect(event.ended?(event.ends_at - 1.second)).to be(false)
      expect(event.ended?(event.ends_at)).to be(true)
    end
  end
end

RSpec.describe Event, ".applied_by" do
  let(:user) { create(:user) }
  let(:now) { Time.current.change(usec: 0) }

  %w[participating waiting].each do |status|
    [ -1, 0, 1 ].each do |seconds|
      it "#{status} で終了まで #{seconds} 秒なら #{seconds.positive? ? '入る' : '入らない'}" do
        event = create(:event, :ongoing, ends_at: now + seconds)
        create(:event_participation, event: event, user: user, status: status)

        expect(Event.applied_by(user, now: now).pluck(:id)).to eq(seconds.positive? ? [ event.id ] : [])
      end
    end
  end

  it "中止・他人の申し込み・未申し込み・開催者だけのイベントは入らない" do
    canceled = create(:event, :canceled)
    create(:event_participation, event: canceled, user: user)
    create(:event_participation)
    create(:event)
    create(:event, post: create(:post, user: user, post_type: "event"))

    expect(Event.applied_by(user, now: now)).to be_empty
  end
end
