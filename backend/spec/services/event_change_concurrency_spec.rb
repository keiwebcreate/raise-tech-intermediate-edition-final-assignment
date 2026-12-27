require "rails_helper"

# 変更・中止・申し込み・削除が同時でも、定員を超えず、待っている人を取り残さず、デッドロックしない（N-15・N-16）
RSpec.describe EventChange, "の同時の操作" do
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

  def new_event(capacity:)
    create(:event, post: create(:post, user: host, post_type: "event"), capacity: capacity)
  end

  # ブロックの並びを、いっせいに流す。DB の接続は5つ（このテスト自身も使う）なので4つまで。
  # 起きてよいエラーは code を返し、それ以外（デッドロックなど）はテストの失敗にする
  def at_once(*jobs)
    ready = Queue.new
    start = Queue.new
    threads = jobs.map do |job|
      Thread.new do
        ActiveRecord::Base.connection_pool.with_connection do
          ready << true
          start.pop
          job.call
          nil
        rescue ApiError => error
          error.code
        end
      end
    end
    jobs.size.times { ready.pop }
    jobs.size.times { start << true }
    threads.map(&:value)
  end

  def apply_job(event, user)
    -> { EventParticipationService.apply(event_id: event.id, user: user) }
  end

  def cancel_job(event, user)
    -> { EventParticipationService.cancel(event_id: event.id, user: user) }
  end

  def edit_job(event, attributes)
    -> { PostEditor.call(user: host, post_id: event.post_id, attributes: attributes) }
  end

  def count_of(event, status)
    EventParticipation.where(event_id: event.id, status: status).count
  end

  it "定員を増やす・参加者の取り消し・新しい申し込みが同時でも、参加はちょうど定員で、待ちは残らない" do
    # たまたま順番に流れて通ることがないように、何回か繰り返す
    5.times do
      event = new_event(capacity: 2)
      users.first(3).each { |user| EventParticipationService.apply(event_id: event.id, user: user) }

      errors = at_once(edit_job(event, { event: { "capacity" => 3 } }), cancel_job(event, users[0]),
                       apply_job(event, users[3]))

      expect(errors).to all(be_nil)
      expect([ count_of(event, "participating"), count_of(event, "waiting") ]).to eq([ 3, 0 ])
    end
  end

  it "定員を減らすのと申し込みが同時でも、定員を超えず、空きがあるのに待たされる人がいない" do
    5.times do
      event = new_event(capacity: 4)
      EventParticipationService.apply(event_id: event.id, user: users[0])

      errors = at_once(edit_job(event, { event: { "capacity" => 2 } }),
                       *users.last(3).map { |user| apply_job(event, user) })

      expect(errors.compact - [ "CAPACITY_BELOW_PARTICIPANTS" ]).to be_empty
      capacity = event.reload.capacity
      participating = count_of(event, "participating")
      expect(participating).to be <= capacity
      expect(participating).to eq(capacity) if count_of(event, "waiting").positive?
    end
  end

  it "変更・投稿の削除・申し込み・中止が同時でも、デッドロックしない" do
    5.times do
      event = new_event(capacity: 2)

      errors = at_once(edit_job(event, { content: "直した #読書", event: { "title" => "勉強会" } }),
                       -> { PostDeletionService.call(user: host, post_id: event.post_id) },
                       apply_job(event, users[0]),
                       -> { EventParticipationService.call_off(event_id: event.id, host: host) })

      expect(errors.compact - [ "POST_NOT_FOUND", "EVENT_CANCELED" ]).to be_empty
    end
  ensure
    Hashtag.where(name: "読書").delete_all
  end
end
