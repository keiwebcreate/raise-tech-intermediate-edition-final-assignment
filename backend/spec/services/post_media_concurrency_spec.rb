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

RSpec.describe PostEditor, "の画像を足す編集と作成の同時操作" do
  self.use_transactional_tests = false

  after do
    Post.delete_all
    User.delete_all
    Hashtag.delete_all
  end

  def add_images_together(actions)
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
    wait_for_image_changes(threads)
  end

  # ensure で残りも待つ。Deadlocked を握りつぶしたり、やり直したりしない。
  def wait_for_image_changes(threads)
    return [] if threads.empty?

    begin
      post = threads.first.value
    ensure
      remaining = wait_for_image_changes(threads.drop(1))
    end
    [ post, *remaining ]
  end

  def expect_own_images(posts, users, keys, copied)
    copies = Array.new(copied.size) { copied.pop }.to_h
    expect(copies.size).to eq(keys.sum(&:size))
    posts.zip(users, keys).each do |post, user, sent|
      expect(post.reload.user_id).to eq(user.id)
      expect(post.media.order(:position).pluck(:s3_key, :position))
        .to eq(sent.each_with_index.map { |key, i| [ copies.fetch(key), i + 1 ] })
    end
  end

  it "画像のない別々の投稿4つに同時に画像2枚を足しても、全部成功して位置は1・2になる" do
    users = create_list(:user, 4)
    copied = Queue.new
    allow(MediaStorage).to receive(:copy) { |from:, to:| copied << [ from, to ] }
    allow(S3ObjectsDeleteJob).to receive(:schedule)

    10.times do
      copied.clear
      posts = users.map { |user| create(:post, user: user) }
      keys = users.map { |user| %w[a b].map { |letter| tmp_image_key(user, letter) } }
      expect(PostMedium.where(post: posts)).to be_empty
      actions = posts.zip(users, keys).map do |post, user, sent|
        -> { described_class.call(user: user, post_id: post.id, attributes: { media: sent }) }
      end

      edited = add_images_together(actions)

      expect(edited.map(&:id)).to eq(posts.map(&:id))
      expect_own_images(edited, users, keys, copied)
      expect(edited.map(&:edited_at)).to all(be_present)
    end
  end

  it "画像を足す編集2つと画像付きの投稿の作成2つを同時にしても、全部成功する" do
    users = create_list(:user, 4)
    copied = Queue.new
    allow(MediaStorage).to receive(:copy) { |from:, to:| copied << [ from, to ] }
    allow(S3ObjectsDeleteJob).to receive(:schedule)

    10.times do
      copied.clear
      existing = users.first(2).map { |user| create(:post, user: user) }
      expect(PostMedium.where(post: existing)).to be_empty
      keys = users.map { |user| %w[a b].map { |letter| tmp_image_key(user, letter) } }
      actions = users.each_with_index.map do |user, i|
        if i < 2
          -> { described_class.call(user: user, post_id: existing.fetch(i).id, attributes: { media: keys.fetch(i) }) }
        else
          -> { PostCreator.call(user: user, attributes: { type: "normal", content: "本文", media: keys.fetch(i) }) }
        end
      end
      before_count = Post.where(user: users).count

      posts = add_images_together(actions)

      expect(Post.where(user: users).count).to eq(before_count + 2)
      expect(posts.map(&:id).uniq.size).to eq(4)
      expect(posts.first(2).map(&:id)).to eq(existing.map(&:id))
      expect_own_images(posts, users, keys, copied)
    end
  end
end
