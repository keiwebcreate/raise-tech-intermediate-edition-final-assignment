require "rails_helper"

# 同じトークンで同時に2回更新しても、成功は1つだけ（detailed-design.md 8.1 の同時の spec の形）
RSpec.describe RefreshToken, "の同時の更新" do
  # スレッドごとに別の DB 接続を使うので、テストを1つのトランザクションで包まない
  self.use_transactional_tests = false

  after do
    RefreshToken.delete_all
    User.delete_all
  end

  it "成功は1つだけ" do
    user = create(:user)

    # たまたま順番に流れて通ることがないように、何回か繰り返す
    successes = Array.new(5) do
      raw = RefreshToken.issue_for(user)
      ready = Queue.new
      start = Queue.new
      threads = Array.new(2) do
        Thread.new do
          ActiveRecord::Base.connection_pool.with_connection do
            ready << true
            start.pop
            RefreshToken.rotate(raw)
          end
        end
      end
      2.times { ready.pop }
      2.times { start << true }
      threads.map(&:value).compact.size
    end

    expect(successes).to eq([ 1, 1, 1, 1, 1 ])
  end
end
