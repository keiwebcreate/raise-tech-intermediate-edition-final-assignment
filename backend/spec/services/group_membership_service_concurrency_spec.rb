require "rails_helper"

# 参加・取り下げ・承認・お断りが同時に来ても、おかしな状態にならない（グループの行をロックして順番にする）
RSpec.describe GroupMembershipService, "の同時の操作" do
  # スレッドごとに別の DB 接続を使うので、テストを1つのトランザクションで包まない
  self.use_transactional_tests = false

  let!(:owner) { create(:user) }
  let!(:user) { create(:user) }

  # グループとメンバーの行は、管理者を消すと連鎖で消える
  after { User.where(id: [ owner.id, user.id ]).delete_all }

  # ブロックの並びを、いっせいに流す。DB の接続は5つ（このテスト自身も使う）なので4つまで。
  # それぞれの結果（返り値か、ApiError の code）を返す
  def at_once(*jobs)
    ready = Queue.new
    start = Queue.new
    threads = jobs.map do |job|
      Thread.new do
        ActiveRecord::Base.connection_pool.with_connection do
          ready << true
          start.pop
          job.call
        rescue ApiError => error
          error.code
        end
      end
    end
    jobs.size.times { ready.pop }
    jobs.size.times { start << true }
    threads.map(&:value)
  end

  def statuses(group)
    GroupMembership.where(group_id: group.id, user_id: user.id).pluck(:status)
  end

  def pending_group
    create(:group, :approval, owner: owner).tap { |group| described_class.join(group_id: group.id, user: user) }
  end

  def approve_job(group)
    -> { described_class.approve(owner: owner, group_id: group.id, username: user.username).last }
  end

  it "同じ人の参加を4つ同時に呼んでも1行で、できたと返るのは1回だけ" do
    # たまたま順番に流れて通ることがないように、何回か繰り返す
    3.times do
      group = create(:group, owner: owner)

      results = at_once(*Array.new(4) { -> { described_class.join(group_id: group.id, user: user) } })

      expect(results.compact).to eq([ "member" ])
      expect(statuses(group)).to eq([ "member" ])
    end
  end

  it "承認とお断りが同時でも、どちらか一方だけが成功する" do
    3.times do
      group = pending_group
      reject = -> { described_class.reject(owner: owner, group_id: group.id, username: user.username) }

      approved, rejected = at_once(approve_job(group), reject)

      if statuses(group) == [ "member" ]
        expect([ approved, rejected ]).to eq([ true, "JOIN_REQUEST_NOT_FOUND" ])
      else
        expect([ approved, rejected, statuses(group) ]).to eq([ "JOIN_REQUEST_NOT_FOUND", nil, [] ])
      end
    end
  end

  it "承認と取り下げが同時でも、最後は行がない" do
    3.times do
      group = pending_group
      leave = -> { described_class.leave(group_id: group.id, user: user) }

      approved, left = at_once(approve_job(group), leave)

      expect(left).to be_nil
      expect([ true, "JOIN_REQUEST_NOT_FOUND" ]).to include(approved)
      expect(statuses(group)).to eq([])
    end
  end
end
