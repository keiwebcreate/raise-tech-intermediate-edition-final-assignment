require "rails_helper"

# 同時に同じ新しいハッシュタグで投稿しても、行は1つで全員が成功する（detailed-design.md 8.1 の同時の spec の形）
RSpec.describe HashtagRecorder, "の同時の記録" do
  # スレッドごとに別の DB 接続を使うので、テストを1つのトランザクションで包まない
  self.use_transactional_tests = false

  let!(:users) { create_list(:user, 4) }

  after do
    Post.where(user_id: users.map(&:id)).delete_all
    Hashtag.delete_all
    User.where(id: users.map(&:id)).delete_all
  end

  def post_at_once(content)
    ready = Queue.new
    start = Queue.new
    # DB の接続は5つ（このテスト自身も使う）
    threads = users.map do |user|
      Thread.new do
        ActiveRecord::Base.connection_pool.with_connection do
          ready << true
          start.pop
          PostCreator.call(user: user, attributes: { type: "normal", content: content })
        end
      end
    end
    users.size.times { ready.pop }
    users.size.times { start << true }
    threads.map(&:value)
  end

  it "全員が投稿でき、hashtags は1行、記録は人数分" do
    # たまたま順番に流れて通ることがないように、何回か繰り返す
    3.times do |round|
      posts = post_at_once("#新しい#{round} の話")

      expect(posts.map(&:id).uniq.size).to eq(4)
      expect(Hashtag.where(name: "新しい#{round}").count).to eq(1)
      expect(PostHashtag.where(post_id: posts.map(&:id)).count).to eq(4)
    end
  end
end
