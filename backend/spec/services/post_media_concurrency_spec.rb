require "rails_helper"

# 画像を足す編集と削除が重なっても、使われないファイルを残さない（detailed-design.md 8.1 の同時の spec の形）
RSpec.describe PostEditor, "と削除の同時の操作" do
  # スレッドごとに別の DB 接続を使うので、テストを1つのトランザクションで包まない
  self.use_transactional_tests = false

  after do
    Post.delete_all
    User.delete_all
  end

  # そろってから同時に始める
  def run_together(*actions)
    ready = Queue.new
    start = Queue.new
    threads = actions.map do |action|
      Thread.new do
        ActiveRecord::Base.connection_pool.with_connection do
          ready << true
          start.pop
          action.call
        end
      end
    end
    threads.size.times { ready.pop }
    threads.size.times { start << true }
    threads.map(&:value)
  end

  it "どちらが先でも、写した画像も元の画像も消す予約になる" do
    user = create(:user)
    deleted = Queue.new
    created = Queue.new
    allow(S3ObjectsDeleteJob).to receive(:schedule) { |keys| keys.each { |key| deleted << key } }
    allow(MediaStorage).to receive(:copy) { |to:, **| created << to }

    # たまたま順番に流れて通ることがないように、何回か繰り返す
    5.times do
      deleted.clear
      created.clear
      medium = create(:post_medium, post: create(:post, user: user))
      post_id = medium.post_id

      run_together(
        lambda do
          PostEditor.call(user: user, post_id: post_id,
                          attributes: { media: [ medium.s3_key, tmp_image_key(user) ] })
        rescue ApiError => error
          raise unless error.code == "POST_NOT_FOUND"
        end,
        -> { PostDeletionService.call(user: user, post_id: post_id) }
      )

      expect(Array.new(deleted.size) { deleted.pop }.sort)
        .to eq((Array.new(created.size) { created.pop } + [ medium.s3_key ]).sort)
      expect(PostMedium.count).to eq(0)
    end
  end
end
