require "rails_helper"

RSpec.describe EventChange, "通知（②）" do
  include EventNotificationHelpers
  before do
    event_notification_fixture
    seat(@people[0])
    seat(@people[1], status: "waiting")
  end

  %w[starts_at ends_at location_type venue online_url].each do |field|
    it "#{field} の変更を参加と待ちだけへ知らせる" do
      if field == "online_url"
        @event.update!(location_type: "online", venue: nil, online_url: "https://example.com/old-secret")
      end
      values = {
        "starts_at" => { "starts_at" => (@event.starts_at + 30.minutes).iso8601 },
        "ends_at" => { "ends_at" => (@event.ends_at + 1.hour).iso8601 },
        "location_type" => { "location_type" => "online", "online_url" => "https://example.com/new-secret" },
        "venue" => { "venue" => "別の会場" },
        "online_url" => { "online_url" => "https://example.com/new-secret" }
      }
      # 定員に空きがあっても、この例では繰り上げを起こさない。
      @event.update_columns(deadline_at: 1.minute.ago)
      edit_event(values.fetch(field))
      type = %w[starts_at ends_at].include?(field) ? "event_time_changed" : "event_place_changed"
      expect_notices(*@people.first(2).map { |user| event_notice(type, user) })
    end
  end

  it "日時2項目と場所と題名を一緒に変えると、新しい題名で1人に2件ずつ届く" do
    @event.update_columns(deadline_at: 1.minute.ago)
    edit_event({ "title" => "新しい題名", "starts_at" => (@event.starts_at + 1.hour).iso8601,
                 "ends_at" => (@event.ends_at + 1.hour).iso8601, "venue" => "新しい会場" })
    @event.reload
    expect_notices(*@people.first(2).flat_map do |user|
      %w[event_time_changed event_place_changed].map { |type| event_notice(type, user) }
    end)
  end

  it "変更の通知は繰り上げより先で、待っていた人にも変更と繰り上げの両方が届く" do
    edit_event({ "capacity" => 3, "venue" => "新しい会場" })
    expect_notices(*@people.first(2).map { |user| event_notice("event_place_changed", user) },
                   event_notice("event_promoted", @people[1]))
    types = Notification.order(:id).pluck(:notification_type)
    expect(types).to eq(%w[event_place_changed event_place_changed event_promoted])
    expect(EventParticipation.where(event: @event, status: "participating").count).to eq(2)
  end

  it "開始・終了・会場の同じ値を送り直しても通知しない" do
    @event.update_columns(deadline_at: 1.minute.ago)
    edit_event({ "starts_at" => @event.starts_at.iso8601, "ends_at" => @event.ends_at.iso8601,
                 "location_type" => "venue", "venue" => @event.venue })
    expect_notices
  end

  it "オンラインの同じURLを送り直しても通知しない" do
    @event.update!(location_type: "online", venue: nil, online_url: "https://example.com/same-secret")
    @event.update_columns(deadline_at: 1.minute.ago)
    edit_event({ "online_url" => @event.online_url })
    expect_notices
  end

  %w[title capacity deadline_at content book media].each do |field|
    it "#{field} だけの変更は日時・場所の通知を作らない" do
      # 待ちが繰り上がる条件を除き、変更自体は実際に保存する。
      EventParticipation.where(event: @event, status: "waiting").delete_all
      values = { "title" => "題名だけ変更", "capacity" => 4,
                 "deadline_at" => (@event.deadline_at + 1.hour).iso8601 }
      case field
      when "content" then edit_event(nil, content: "説明だけ変更")
      when "book" then edit_event(nil, book_id: create(:book).id)
      when "media" then edit_event(nil, media: [ tmp_image_key(@host) ])
      else edit_event({ field => values.fetch(field) })
      end
      expect_notices
      expect(Post.find(@event.post_id).edited_at).to be_present
    end
  end

  it "定員だけを増やすと繰り上がった人だけに #9 が届く" do
    edit_event({ "capacity" => 3 })
    expect_notices(event_notice("event_promoted", @people[1]))
  end

  it "締め切りだけを延ばすと繰り上がった人だけに #9 が届く" do
    @event.update_columns(deadline_at: 1.minute.ago)
    edit_event({ "deadline_at" => @event.starts_at.iso8601 })
    expect_notices(event_notice("event_promoted", @people[1]))
  end

  it "入力の誤りなら日時・場所の変更も通知も残らない" do
    expect { edit_event({ "title" => "", "venue" => "保存されない会場" }) }
      .to raise_error(ActiveRecord::RecordInvalid)
    expect(@event.reload.venue).to eq("渋谷の会議室")
    expect_notices
  end

  it "通知を作ったあとの保存に失敗しても、通知・繰り上げ・変更が全部戻る" do
    allow(HashtagRecorder).to receive(:call).and_raise("保存の失敗")
    expect { edit_event({ "venue" => "戻る会場" }, content: "#変更") }.to raise_error(RuntimeError, "保存の失敗")
    expect(@event.reload.venue).to eq("渋谷の会議室")
    expect(EventParticipation.where(event: @event, user: @people[1]).sole.status).to eq("waiting")
    expect_notices
  end
end

# イベントの変更（event.md 4.6・7.2）。PostEditor の中で行うので、PostEditor を呼んで確かめる
RSpec.describe EventChange do
  let(:user) { create(:user) }
  let(:post_record) { create(:post, user: user, post_type: "event", content: "説明", created_at: 1.day.ago) }
  let!(:event) { create(:event, post: post_record, capacity: 3) }

  def edit(event_value, **attributes)
    PostEditor.call(user: user, post_id: post_record.id, attributes: attributes.merge(event: event_value))
  end

  def participate(status: "participating", created_at: Time.current)
    create(:event_participation, event: event, status: status, created_at: created_at)
  end

  def statuses_of(*participations)
    participations.map { |participation| participation.reload.status }
  end

  def iso(time)
    time.iso8601
  end

  def edited_at
    post_record.reload.edited_at
  end

  describe "送った項目" do
    it "送った項目だけを変えて、editedAt が入る" do
      starts_at = event.starts_at

      edited = edit({ "title" => " 勉強会 ", "capacity" => 5 })

      expect(edited.event).to have_attributes(title: "勉強会", capacity: 5)
      expect(event.reload).to have_attributes(title: "勉強会", capacity: 5, venue: "渋谷の会議室", starts_at: starts_at)
      expect(edited_at).to be_within(5.seconds).of(Time.current)
    end

    it "何も送らない・同じ値を送るときは editedAt が入らない" do
      [ {}, { "title" => "読書会" }, { "title" => " 読書会 ", "capacity" => 3 }, { "starts_at" => iso(event.starts_at) },
        { "venue" => "渋谷の会議室" }, { "online_url" => "https://example.com" } ].each do |value|
        edit(value)

        expect(edited_at).to be_nil, value.inspect
      end
    end

    it "canceledAt や postId を送っても使わない" do
      edit({ "canceled_at" => iso(Time.current), "post_id" => create(:post).id, "id" => 0 })

      expect(event.reload).to have_attributes(canceled_at: nil, post_id: post_record.id)
      expect(edited_at).to be_nil
    end

    it "本文と一緒に直せる。event を送らなければ、イベントはそのまま" do
      PostEditor.call(user: user, post_id: post_record.id, attributes: { content: "直した説明" })

      expect(post_record.reload.content).to eq("直した説明")
      expect(event.reload.title).to eq("読書会")
    end
  end

  describe "場所の切り替え" do
    let(:url) { "https://example.com/meeting" }

    it "会場からオンラインにすると会場が消え、戻すと URL が消える" do
      edit({ "location_type" => "online", "online_url" => url })
      expect(event.reload).to have_attributes(location_type: "online", venue: nil, online_url: url)

      edit({ "location_type" => "venue", "venue" => "図書館" })
      expect(event.reload).to have_attributes(location_type: "venue", venue: "図書館", online_url: nil)
    end

    it "切り替えたのに新しいほうがなければ、その欄の誤り" do
      expect(post_error { edit({ "location_type" => "online" }) })
        .to eq("event.online_url": [ "https:// で始まる URL を入力してください" ])
      expect(event.reload.location_type).to eq("venue")
    end

    it "会場のイベントに URL だけ送っても保存しない" do
      edit({ "online_url" => url })

      expect(event.reload.online_url).to be_nil
      expect(edited_at).to be_nil
    end
  end

  describe "日時と締め切り" do
    it "過ぎた締め切りのまま、会場と終了だけ直せる" do
      event.update_columns(deadline_at: 1.hour.ago)
      ends_at = event.ends_at + 1.hour

      edit({ "venue" => "図書館", "ends_at" => iso(ends_at) })

      expect(event.reload).to have_attributes(venue: "図書館", ends_at: ends_at)
    end

    it "過ぎた締め切りは、先へ延ばせる" do
      event.update_columns(deadline_at: 1.hour.ago)
      deadline_at = event.starts_at

      edit({ "deadline_at" => iso(deadline_at) })

      expect(event.reload.deadline_at).to eq(deadline_at)
    end

    it "締め切りを過去に変えることはできない" do
      expect(post_error { edit({ "deadline_at" => iso(1.hour.ago) }) })
        .to eq("event.deadline_at": [ Event::DEADLINE_MESSAGE ])
    end

    it "開始を締め切りより前に動かすと、締め切りの誤り" do
      starts_at = event.deadline_at - 1.hour

      expect(post_error { edit({ "starts_at" => iso(starts_at), "ends_at" => iso(starts_at + 1.hour) }) })
        .to eq("event.deadline_at": [ Event::DEADLINE_MESSAGE ])
    end

    it "読めない日時は、その欄の誤り" do
      expect(post_error { edit({ "starts_at" => "2027-01-10" }) })
        .to eq("event.starts_at": [ "開始日時を入力してください" ])
    end
  end

  describe "開始したあと・中止したあと" do
    it "開始の1秒前までは直せる" do
      travel_to(event.starts_at - 1.second) { edit({ "title" => "勉強会" }) }

      expect(event.reload.title).to eq("勉強会")
    end

    it "開始のちょうどから EVENT_STARTED。本文だけの変更も断る" do
      travel_to(event.starts_at) do
        expect(post_error { edit({ "title" => "勉強会" }) }).to eq("EVENT_STARTED")
        expect(post_error { PostEditor.call(user: user, post_id: post_record.id, attributes: { content: "直し" }) })
          .to eq("EVENT_STARTED")
      end
      expect(post_record.reload.content).to eq("説明")
      expect(event.reload.title).to eq("読書会")
    end

    it "中止は EVENT_CANCELED。開始のあとでも中止が先で、本文だけの変更も断る" do
      event.update_columns(canceled_at: Time.current)

      expect(post_error { edit(nil, content: "直し") }).to eq("EVENT_CANCELED")
      travel_to(event.starts_at) { expect(post_error { edit({ "title" => "勉強会" }) }).to eq("EVENT_CANCELED") }
      expect(post_record.reload.content).to eq("説明")
    end

    it "409 は、入力の誤りより先" do
      event.update_columns(canceled_at: Time.current)

      expect(post_error { edit("おかしな値", content: "") }).to eq("EVENT_CANCELED")
    end

    it "ない本は、409 より先に 404" do
      event.update_columns(canceled_at: Time.current)

      expect(post_error { edit(nil, book_id: 0) }).to eq("BOOK_NOT_FOUND")
    end

    it "確かめたあとで開始の時刻が来たら、保存のロックの中で断る" do
      allow(MediaStorage).to receive(:copy) { travel_to(event.starts_at) }

      expect(post_error { edit({ "title" => "勉強会" }, media: [ tmp_image_key(user) ]) }).to eq("EVENT_STARTED")
      expect(event.reload.title).to eq("読書会")
    end
  end

  describe "定員" do
    before { 2.times { participate } }

    it "参加者と同じ数にはできる" do
      edit({ "capacity" => 2 })

      expect(event.reload.capacity).to eq(2)
    end

    it "1つ少ないと CAPACITY_BELOW_PARTICIPANTS で、文言に人数が入る" do
      error = nil
      participate

      begin
        edit({ "capacity" => 2 })
      rescue ApiError => e
        error = e
      end

      message = "定員は今の参加者の数（3人）より少なくできません"
      expect(error).to have_attributes(status: :conflict, code: "CAPACITY_BELOW_PARTICIPANTS", message: message,
                                       errors: [ { field: "event.capacity", message: message } ])
      expect(event.reload.capacity).to eq(3)
    end

    it "1や101は、参加者の数に引っかからなければ入力の誤り" do
      expect(post_error { edit({ "capacity" => 101 }) }).to eq("event.capacity": [ "定員は2〜100人で入力してください" ])
      expect(post_error { edit({ "capacity" => 1 }) }).to eq("CAPACITY_BELOW_PARTICIPANTS")
      EventParticipation.where(event_id: event.id).delete_all
      expect(post_error { edit({ "capacity" => 1 }) }).to eq("event.capacity": [ "定員は2〜100人で入力してください" ])
    end

    it "参加者がいなければ、おかしな数は 409 ではなく入力の誤り" do
      EventParticipation.where(event_id: event.id).delete_all

      [ -1, 0, 10**30 ].each do |value|
        expect(post_error { edit({ "capacity" => value }) })
          .to eq("event.capacity": [ "定員は2〜100人で入力してください" ]), value.to_s
      end
      expect(event.reload.capacity).to eq(3)
    end

    it "キャンセル待ちは数えない" do
      participate(status: "waiting")
      event.update_columns(deadline_at: 1.hour.ago)

      edit({ "capacity" => 2 })

      expect(event.reload.capacity).to eq(2)
    end

    it "確かめたあとで申し込みが増えても、保存のロックの中で断る" do
      EventParticipation.where(event_id: event.id).delete_all
      allow(MediaStorage).to receive(:copy) { 3.times { participate } }

      expect(post_error { edit({ "capacity" => 2 }, media: [ tmp_image_key(user) ]) })
        .to eq("CAPACITY_BELOW_PARTICIPANTS")
      expect(event.reload.capacity).to eq(3)
      expect(post_record.reload).to have_attributes(edited_at: nil, media: [])
    end
  end

  describe "繰り上げ" do
    let!(:participants) { Array.new(3) { participate(created_at: 1.hour.ago) } }
    let!(:waiting) { Array.new(3) { |i| participate(status: "waiting", created_at: (30 - i).minutes.ago) } }

    it "定員を2増やすと、先頭の2人が参加になる" do
      edit({ "capacity" => 5 })

      expect(statuses_of(*waiting)).to eq(%w[participating participating waiting])
    end

    it "締め切りを延ばすと、空いた席の分だけ繰り上がる" do
      event.update_columns(deadline_at: 1.hour.ago)
      participants.first.destroy!

      edit({ "deadline_at" => iso(event.starts_at) })

      expect(statuses_of(*waiting)).to eq(%w[participating waiting waiting])
    end

    it "締め切りが過ぎたままなら、定員を増やしても繰り上げない" do
      event.update_columns(deadline_at: 1.hour.ago)

      edit({ "capacity" => 5 })

      expect(statuses_of(*waiting)).to eq(%w[waiting waiting waiting])
    end
  end

  describe "入力の誤り" do
    it "event がハッシュでなければ 422" do
      [ "a", 1, [], false ].each do |value|
        expect(post_error { edit(value) }).to eq(event: [ "イベントの内容が正しくありません" ]), value.inspect
      end
    end

    it "本文とイベントの誤りは1回で返り、本文も本も画像もイベントも変わらない" do
      book = create(:book)

      expect(post_error { edit({ "title" => "", "venue" => "図書館" }, content: "", book_id: book.id, media: [ tmp_image_key(user) ]) })
        .to eq(content: [ "本文を入力してください" ], "event.title": [ "題名を入力してください" ])
      expect(post_record.reload).to have_attributes(content: "説明", book_id: nil, media: [], edited_at: nil)
      expect(event.reload.venue).to eq("渋谷の会議室")
      expect(s3_copies).to be_empty
    end

    it "保存に失敗したら、イベントも変わらない" do
      allow(HashtagRecorder).to receive(:call).and_raise(ActiveRecord::Deadlocked)

      expect { edit({ "title" => "勉強会" }, content: "#映画") }.to raise_error(ActiveRecord::Deadlocked)
      expect(event.reload.title).to eq("読書会")
    end
  end

  # 参加者0人で確かめたあとに申し込みが入る形を、順番を決めて見る（ロックの中の確かめを外すと赤になる）
  describe "#check と #save!" do
    it "ロックの中で、定員をもう一度確かめる" do
      change = EventChange.new({ "capacity" => 2 })
      record = Post.find(post_record.id)
      change.check(record)
      expect(record.errors).to be_empty
      3.times { participate }

      expect(post_error { Post.transaction { change.save!(Post.lock.find(record.id)) } })
        .to eq("CAPACITY_BELOW_PARTICIPANTS")
      expect(event.reload.capacity).to eq(3)
    end

    # 投稿を読んだあと、イベントを読む前に、同じ投稿が消されることがある
    it "確かめる前に投稿が消されていたら、POST_NOT_FOUND" do
      [ nil, { "capacity" => 5 } ].each do |value|
        target = create(:event, post: create(:post, user: user, post_type: "event")).post_id
        record = Post.find(target)
        Post.where(id: target).delete_all

        expect(post_error { EventChange.new(value).check(record) }).to eq("POST_NOT_FOUND"), value.inspect
      end
    end

    it "ロックの中の入力の誤りも、event. の付いた名前で返る" do
      change = EventChange.new({ "deadline_at" => iso(1.minute.from_now) })
      record = Post.find(post_record.id)
      change.check(record)
      expect(record.errors).to be_empty

      travel_to(2.minutes.from_now) do
        expect(post_error { Post.transaction { change.save!(Post.lock.find(record.id)) } })
          .to eq("event.deadline_at": [ Event::DEADLINE_MESSAGE ])
      end
    end
  end
end
