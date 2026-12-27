require "rails_helper"

# 同時にいいねしても1件（like.md 3章・7章。detailed-design.md 8.1 の同時の spec の形）
RSpec.describe PostLikeCreator, "の同時のいいね" do
  # スレッドごとに別の DB 接続を使うので、テストを1つのトランザクションで包まない
  self.use_transactional_tests = false

  let!(:user) { create(:user) }
  let!(:target) { create(:post) }

  # いいねは、投稿と利用者を消すと一緒に消える
  after do
    author_id = target.user_id
    Post.where(id: target.id).delete_all
    User.where(id: [ user.id, author_id ]).delete_all
  end

  def like_at_once(count: 4)
    ready = Queue.new
    start = Queue.new
    # DB の接続は5つ（このテスト自身も使う）
    threads = Array.new(count) do
      Thread.new do
        ActiveRecord::Base.connection_pool.with_connection do
          ready << true
          start.pop
          described_class.call(user: user, post_id: target.id)
        end
      end
    end
    count.times { ready.pop }
    count.times { start << true }
    threads.map(&:value)
  end

  it "1件だけできて、作ったのは1回だけ" do
    # たまたま順番に流れて通ることがないように、何回か繰り返す
    3.times do
      results = like_at_once

      expect(PostLike.count).to eq(1)
      expect(results.count(true)).to eq(1)
      PostLike.delete_all
    end
  end
end
