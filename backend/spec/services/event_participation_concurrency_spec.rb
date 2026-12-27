require "rails_helper"

# 同時に申し込んでも定員を超えず、繰り上げがもれなく1回になる（N-15・N-16。detailed-design.md 8.1 の同時の spec の形）
RSpec.describe EventParticipationService, "の同時の申し込み" do
  # スレッドごとに別の DB 接続を使うので、テストを1つのトランザクションで包まない
  self.use_transactional_tests = false

  let!(:host) { create(:user) }
  let!(:users) { create_list(:user, 4) }

  # イベントと申し込みは、投稿を消すと連鎖で消える
  after do
    ids = [ host.id, *users.map(&:id) ]
    Post.where(user_id: ids).delete_all
    User.where(id: ids).delete_all
  end

  def new_event(capacity: 2)
    create(:event, post: create(:post, user: host, post_type: "event"), capacity: capacity)
  end

  # ブロックの並びを、いっせいに流す。DB の接続は5つ（このテスト自身も使う）なので4つまで
  def at_once(*jobs)
    ready = Queue.new
    start = Queue.new
    threads = jobs.map do |job|
      Thread.new do
        ActiveRecord::Base.connection_pool.with_connection do
          ready << true
          start.pop
          job.call
        end
      end
    end
    jobs.size.times { ready.pop }
    jobs.size.times { start << true }
    threads.each(&:value)
  end

  def apply_job(event, user)
    -> { described_class.apply(event_id: event.id, user: user) }
  end

  def cancel_job(event, user)
    -> { described_class.cancel(event_id: event.id, user: user) }
  end

  def user_ids_of(event, status)
    EventParticipation.where(event_id: event.id, status: status).pluck(:user_id)
  end

  it "定員2に4人が同時に申し込むと、参加2・待ち2" do
    # たまたま順番に流れて通ることがないように、何回か繰り返す
    5.times do
      event = new_event

      at_once(*users.map { |user| apply_job(event, user) })

      expect([ user_ids_of(event, "participating").size, user_ids_of(event, "waiting").size ]).to eq([ 2, 2 ])
    end
  end

  it "申し込みがまだない別々のイベントへ同時に申し込んでも、全員が成功する（デッドロックしない）" do
    5.times do
      events = users.map { new_event }

      at_once(*events.zip(users).map { |event, user| apply_job(event, user) })

      expect(EventParticipation.where(event_id: events.map(&:id), status: "participating").count).to eq(4)
    end
  end

  it "取り消し2つと申し込みが同時でも、参加はちょうど定員で、前からの待ちが繰り上がる" do
    newcomer = create(:user)
    5.times do
      event = new_event
      users.each { |user| described_class.apply(event_id: event.id, user: user) }

      at_once(cancel_job(event, users[0]), cancel_job(event, users[1]), apply_job(event, newcomer))

      expect(user_ids_of(event, "participating")).to contain_exactly(users[2].id, users[3].id)
      expect(user_ids_of(event, "waiting")).to eq([ newcomer.id ])
    end
  ensure
    User.where(id: newcomer&.id).delete_all
  end

  it "同じ人が同時に4回申し込んでも1件" do
    5.times do
      event = new_event

      at_once(*Array.new(4) { apply_job(event, users[0]) })

      expect(EventParticipation.where(event_id: event.id).count).to eq(1)
    end
  end
end
