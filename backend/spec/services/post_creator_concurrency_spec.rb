require "rails_helper"

RSpec.describe PostCreator, "の同時の送り直し" do
  self.use_transactional_tests = false

  after do
    User.delete_all
    Hashtag.delete_all
  end

  it "2つ同時に送っても毎回1件で、使わない画像だけを消す予約にする" do
    user = create(:user)
    copied = Queue.new
    deleted = Queue.new
    allow(MediaStorage).to receive(:copy) { |to:, **| copied << to }
    allow(S3ObjectsDeleteJob).to receive(:schedule) { |keys| keys.each { |key| deleted << key } }

    5.times do |n|
      copied.clear
      deleted.clear
      request_key = format("%032x", n)
      ready = Queue.new
      start = Queue.new
      threads = 2.times.map do
        Thread.new do
          ActiveRecord::Base.connection_pool.with_connection do
            ready << true
            start.pop
            described_class.call(user: user, attributes: { type: "normal", content: "本文",
                                 media: [ tmp_image_key(user) ], request_key: request_key }).id
          end
        end
      end
      2.times { ready.pop }
      2.times { start << true }
      ids = threads.map(&:value)

      expect(ids.uniq.size).to eq(1)
      expect(Post.where(user: user, request_key: request_key).count).to eq(1)
      remaining = PostMedium.where(post_id: ids.first).pluck(:s3_key)
      expect(remaining.size).to eq(1)
      expect(Array.new(deleted.size) { deleted.pop }.sort)
        .to eq((Array.new(copied.size) { copied.pop } - remaining).sort)
    end
  end
end

RSpec.describe PostCreator, "の画像付き投稿の同時作成" do
  self.use_transactional_tests = false

  after do
    Post.delete_all # イベント・画像・投稿のハッシュタグも DB の連鎖削除で消える
    User.delete_all
    Hashtag.delete_all
  end

  def create_together(users, attributes)
    ready = Queue.new
    start = Queue.new
    threads = users.map do |user|
      Thread.new do
        ActiveRecord::Base.connection_pool.with_connection do
          ready << true
          start.pop
          described_class.call(user: user, attributes: attributes.fetch(user.id))
        end
      end
    end
    threads.size.times { ready.pop }
    threads.size.times { start << true }
    wait_for_creations(threads)
  end

  # 例外は受けず、失敗したスレッドがあっても、残りの終了を待ってから伝える。
  def wait_for_creations(threads)
    return [] if threads.empty?

    begin
      post = threads.first.value
    ensure
      remaining = wait_for_creations(threads.drop(1))
    end
    [ post, *remaining ]
  end

  it "別々の4人が画像4枚の投稿を同時に作っても、毎回4件できて自分の画像が付く" do
    users = create_list(:user, 4)
    copied = Queue.new
    allow(MediaStorage).to receive(:copy) { |from:, to:| copied << [ from, to ] }
    allow(S3ObjectsDeleteJob).to receive(:schedule)

    10.times do
      copied.clear
      attributes = users.to_h do |user|
        [ user.id, { type: "normal", content: "本文",
                     media: %w[a b c d].map { |letter| tmp_image_key(user, letter) } } ]
      end
      before_count = Post.where(user: users).count

      posts = create_together(users, attributes)

      expect(Post.where(user: users).count).to eq(before_count + 4)
      expect(posts.map(&:id).uniq.size).to eq(4)
      copies = Array.new(copied.size) { copied.pop }.to_h
      expect(copies.size).to eq(16)
      posts.zip(users).each do |post, user|
        expect(post.reload).to have_attributes(user_id: user.id, post_type: "normal")
        expect(post.media.order(:position).pluck(:s3_key, :position))
          .to eq(attributes.fetch(user.id).fetch(:media).each_with_index.map { |key, i| [ copies.fetch(key), i + 1 ] })
      end
    end
  end

  it "別々の4人が画像付きのイベントを同時に開いても、毎回4件できる" do
    users = create_list(:user, 4)
    copied = Queue.new
    allow(MediaStorage).to receive(:copy) { |from:, to:| copied << [ from, to ] }
    allow(S3ObjectsDeleteJob).to receive(:schedule)
    starts_at = 3.days.from_now.change(min: 0, sec: 0, usec: 0)
    event = { title: "読書会", starts_at: starts_at.iso8601, ends_at: (starts_at + 2.hours).iso8601,
              location_type: "venue", venue: "会議室", capacity: 4, deadline_at: (starts_at - 1.day).iso8601 }

    10.times do
      copied.clear
      attributes = users.to_h do |user|
        [ user.id, { type: "event", content: "イベントの説明", media: [ tmp_image_key(user) ], event: event } ]
      end
      before_count = Post.where(user: users).count
      before_events = Event.joins(:post).where(posts: { user_id: users.map(&:id) }).count

      posts = create_together(users, attributes)

      expect(Post.where(user: users).count).to eq(before_count + 4)
      expect(Event.joins(:post).where(posts: { user_id: users.map(&:id) }).count).to eq(before_events + 4)
      expect(posts.map(&:id).uniq.size).to eq(4)
      copies = Array.new(copied.size) { copied.pop }.to_h
      expect(copies.size).to eq(4)
      posts.zip(users).each do |post, user|
        expect(post.reload).to have_attributes(user_id: user.id, post_type: "event")
        expect(post.event).to be_persisted
        expect(post.media.pluck(:s3_key, :position)).to eq([ [ copies.fetch(tmp_image_key(user)), 1 ] ])
      end
    end
  end
end
