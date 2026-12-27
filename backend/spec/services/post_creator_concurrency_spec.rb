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
