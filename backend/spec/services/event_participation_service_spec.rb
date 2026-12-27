require "rails_helper"

# 申し込み・取り消し・繰り上げ（event.md 4.3〜4.5。確かめる順は detailed-design.md 2.5）
RSpec.describe EventParticipationService do
  let(:host) { create(:user) }
  let(:event) { create(:event, post: create(:post, user: host, post_type: "event"), capacity: 2) }
  let(:users) { create_list(:user, 4) }

  def apply(user, event_id: event.id)
    described_class.apply(event_id: event_id, user: user)
  end

  def cancel(user, event_id: event.id)
    described_class.cancel(event_id: event_id, user: user)
  end

  # [ 申し込んだ人, 状態 ] の並び（申し込んだ順）
  def rows
    EventParticipation.where(event_id: event.id).applied_order.map { |row| [ row.user_id, row.status ] }
  end

  def expect_rows(*pairs)
    expect(rows).to eq(pairs.map { |user, status| [ user.id, status ] })
  end

  describe "申し込み" do
    it "席があれば参加、満席ならキャンセル待ち" do
      users.first(3).each { |user| apply(user) }

      expect_rows([ users[0], "participating" ], [ users[1], "participating" ], [ users[2], "waiting" ])
    end

    it "もう申し込んでいれば、何も変わらない" do
      apply(users[0])

      expect { apply(users[0]) }.not_to change { EventParticipation.sole.attributes }
    end

    it "締め切りのちょうどから EVENT_CLOSED" do
      travel_to(event.deadline_at - 1.second) { apply(users[0]) }
      travel_to(event.deadline_at) { expect(post_error { apply(users[1]) }).to eq("EVENT_CLOSED") }

      expect_rows([ users[0], "participating" ])
    end

    it "中止は EVENT_CANCELED。締め切りのあとでも中止が先" do
      event.update!(canceled_at: Time.current)

      expect(post_error { apply(users[0]) }).to eq("EVENT_CANCELED")
      travel_to(event.deadline_at) { expect(post_error { apply(users[0]) }).to eq("EVENT_CANCELED") }
      expect(rows).to be_empty
    end

    it "開催者は HOST_CANNOT_APPLY。締め切りのあとは EVENT_CLOSED が先" do
      expect(post_error { apply(host) }).to eq("HOST_CANNOT_APPLY")
      travel_to(event.deadline_at) { expect(post_error { apply(host) }).to eq("EVENT_CLOSED") }
      expect(rows).to be_empty
    end

    it "消えたイベントは POST_NOT_FOUND" do
      expect(post_error { apply(users[0], event_id: 0) }).to eq("POST_NOT_FOUND")
    end

    it "申し込んでいる人は、締め切りや中止のあとでも何もせず終わる" do
      apply(users[0])

      travel_to(event.deadline_at) { expect(post_error { apply(users[0]) }).to be_nil }
      event.update!(canceled_at: Time.current)
      expect(post_error { apply(users[0]) }).to be_nil
      expect_rows([ users[0], "participating" ])
    end
  end

  describe "取り消し" do
    before { users.each { |user| apply(user) } } # 参加2・待ち2

    it "参加者が抜けると、待ちの先頭だけが参加になる" do
      cancel(users[0])

      expect_rows([ users[1], "participating" ], [ users[2], "participating" ], [ users[3], "waiting" ])
    end

    it "待ちの人が抜けても、繰り上げない" do
      cancel(users[2])

      expect_rows([ users[0], "participating" ], [ users[1], "participating" ], [ users[3], "waiting" ])
    end

    it "締め切りのあとは、席が空いたまま" do
      travel_to(event.deadline_at) { cancel(users[0]) }

      expect_rows([ users[1], "participating" ], [ users[2], "waiting" ], [ users[3], "waiting" ])
    end

    it "開始のちょうどから EVENT_STARTED" do
      travel_to(event.starts_at) { expect(post_error { cancel(users[0]) }).to eq("EVENT_STARTED") }
      travel_to(event.starts_at - 1.second) { expect(post_error { cancel(users[0]) }).to be_nil }
    end

    it "中止は EVENT_CANCELED" do
      event.update!(canceled_at: Time.current)

      expect(post_error { cancel(users[0]) }).to eq("EVENT_CANCELED")
      expect(rows.size).to eq(4)
    end

    it "申し込んでいなければ、開始や中止のあとでも何もしない" do
      event.update!(canceled_at: Time.current)

      travel_to(event.starts_at) { expect(post_error { cancel(create(:user)) }).to be_nil }
      expect(rows.size).to eq(4)
    end

    it "取り消して申し込み直すと、待ちの最後になる" do
      cancel(users[0])
      apply(users[0])

      expect_rows([ users[1], "participating" ], [ users[2], "participating" ], [ users[3], "waiting" ],
                  [ users[0], "waiting" ])
    end

    it "消えたイベントは POST_NOT_FOUND" do
      expect(post_error { cancel(users[0], event_id: 0) }).to eq("POST_NOT_FOUND")
    end
  end

  describe "繰り上げ" do
    let(:applied_at) { 1.hour.ago }

    def wait(user, created_at: applied_at)
      create(:event_participation, :waiting, event: event, user: user, created_at: created_at)
    end

    def promote
      described_class.promote!(event)
    end

    it "申し込んだ日時が古い順。同じなら id の小さい順で、空いた席の数だけ" do
      wait(users[0])
      wait(users[1])
      wait(users[2])
      wait(users[3], created_at: applied_at - 1.second)

      promote

      expect_rows([ users[3], "participating" ], [ users[0], "participating" ], [ users[1], "waiting" ],
                  [ users[2], "waiting" ])
    end

    it "空きがなければ0人" do
      create_list(:event_participation, 2, event: event)
      waiting = wait(users[0])

      promote

      expect(waiting.reload.status).to eq("waiting")
    end

    it "締め切りのあとと中止のあとは繰り上げない" do
      waiting = wait(users[0])

      travel_to(event.deadline_at) { promote }
      expect(waiting.reload.status).to eq("waiting")

      event.update!(canceled_at: Time.current)
      promote
      expect(waiting.reload.status).to eq("waiting")
    end
  end

  describe "中止（call_off）" do
    def call_off(by: host, event_id: event.id)
      described_class.call_off(event_id: event_id, host: by)
    end

    before { users.first(3).each { |user| apply(user) } } # 参加2・待ち1

    it "canceled_at を入れる。申し込みは消さない" do
      call_off

      expect(event.reload.canceled_at).to be_within(5.seconds).of(Time.current)
      expect(rows.size).to eq(3)
    end

    it "開始のあと・終了の前はできる" do
      travel_to(event.starts_at) { expect(post_error { call_off }).to be_nil }

      expect(event.reload.canceled_at).to be_present
    end

    it "終了のちょうどから EVENT_ENDED" do
      travel_to(event.ends_at) { expect(post_error { call_off }).to eq("EVENT_ENDED") }

      expect(event.reload.canceled_at).to be_nil
    end

    it "2回目は何もしない。中止して終わったあとでも成功する" do
      call_off
      canceled_at = event.reload.canceled_at

      travel_to(1.minute.from_now) { expect(post_error { call_off }).to be_nil }
      travel_to(event.ends_at) { expect(post_error { call_off }).to be_nil }

      expect(event.reload.canceled_at).to eq(canceled_at)
    end

    it "開催者でない人は POST_NOT_FOUND（終了のあとや中止のあとでも）" do
      expect(post_error { call_off(by: users[0]) }).to eq("POST_NOT_FOUND")
      travel_to(event.ends_at) { expect(post_error { call_off(by: users[0]) }).to eq("POST_NOT_FOUND") }
      expect(event.reload.canceled_at).to be_nil
      call_off
      expect(post_error { call_off(by: users[0]) }).to eq("POST_NOT_FOUND")
    end

    it "ないイベントは POST_NOT_FOUND" do
      expect(post_error { call_off(event_id: 0) }).to eq("POST_NOT_FOUND")
    end

    it "中止のあとは、申し込みも取り消しもできず、繰り上げが起きない" do
      call_off

      expect(post_error { apply(users[3]) }).to eq("EVENT_CANCELED")
      expect(post_error { cancel(users[0]) }).to eq("EVENT_CANCELED")
      described_class.promote!(event.reload)
      expect_rows([ users[0], "participating" ], [ users[1], "participating" ], [ users[2], "waiting" ])
    end
  end
end
