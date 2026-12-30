require "rails_helper"
require "timeout"

RSpec.describe "記事の同時操作（PR A）" do
  self.use_transactional_tests = false
  include ArticleHelpers
  let!(:user) { create(:user) }
  let!(:owner) { create(:user) }

  before { ActiveJob::Base.queue_adapter.enqueued_jobs.clear }
  around do |example|
    deadlocks = Queue.new
    listener = ->(*args) do
      deadlocks << args.last[:sql] if args.last[:exception]&.first == "ActiveRecord::Deadlocked"
    end
    ActiveSupport::Notifications.subscribed(listener, "sql.active_record") { example.run }
    expect(deadlocks.size).to eq(0)
  end
  after do
    cleanup_accounts([ user.id, owner.id ])
    ActiveJob::Base.queue_adapter.enqueued_jobs.clear
  end

  def publish(**attributes)
    ArticleCreator.call(user: user, attributes: article_attributes(**attributes))
  end

  # すべてのスレッドを回収してから例外を返す。待ち時間では順番を決めない。
  def while_copying(first, second)
    copied = Queue.new
    resume = Queue.new
    keys = []
    allow(TemporaryImage).to receive(:copy).and_wrap_original do |original, *args, **kwargs|
      original.call(*args, **kwargs).tap do |key|
        keys << key
        copied << true
        Timeout.timeout(15) { resume.pop }
      end
    end
    thread = Thread.new do
      ActiveRecord::Base.connection_pool.with_connection { first.call }
    rescue StandardError => error
      error
    end
    begin
      Timeout.timeout(15) { copied.pop }
      second.call
    ensure
      resume << true
      thread.join(20)
      if thread.alive?
        thread.kill
        thread.join
        raise "記事の操作が停止したまま"
      end
    end
    [ thread.value, keys ]
  end

  it "同じ requestKey の2公開は同じ記事1つで、余分なコピーは削除予約" do
    # 定数の存在は開始前に確認し、未実装の赤でスレッドを待たせない。
    ArticleCreator
    attributes = article_attributes(request_key: "c" * 32, header_image_key: tmp_image_key(user))
    results = []
    mutex = Mutex.new
    barrier = ConditionVariable.new
    copies = 0
    allow(TemporaryImage).to receive(:copy).and_wrap_original do |original, *args, **kwargs|
      original.call(*args, **kwargs).tap do
        mutex.synchronize do
          copies += 1
          barrier.broadcast
          Timeout.timeout(15) { barrier.wait(mutex) until copies == 2 }
        end
      end
    end
    # S3 の接続を先に作る。2つのスレッドが同時に作ると、片方の接続に残るコピーの記録が s3_copies から見えない
    MediaStorage.client
    outcomes = at_once(*Array.new(2) do
      lambda do
        result = ArticleCreator.call(user: user, attributes: attributes)
        mutex.synchronize { results << result.id }
      end
    end)
    expect(outcomes).to eq(%w[OK OK])
    expect(results.uniq.size).to eq(1)
    expect([ Post.where(user: user).count, Article.count ]).to eq([ 1, 1 ])
    used = Post.find(results.first).article.image_keys
    copied = s3_copies.map { |request| request[:params][:key] }
    expect(scheduled_s3_keys).to contain_exactly(*(copied - used))
  end

  it "削除が先：編集のコピー中に削除すると404で、全コピーと旧画像を1回ずつ削除予約" do
    article = published_article(user: user, header_image_key: "articles/2026/12/old.webp")
    ArticleEditor
    result, copied = while_copying(
      -> { ArticleEditor.call(user: user, post_id: article.post_id, attributes: { header_image_key: tmp_image_key(user) }) },
      -> { PostDeletionService.call(user: user, post_id: article.post_id) }
    )
    expect(result).to be_a(ApiError)
    expect(result.code).to eq("POST_NOT_FOUND")
    expect(Post.exists?(article.post_id)).to be(false)
    expect(scheduled_s3_keys).to contain_exactly(article.header_image_key, *copied)
  end

  it "編集が先：編集の確定後に削除が進み、新旧画像を1回ずつ削除予約" do
    article = published_article(user: user, header_image_key: "articles/2026/12/old.webp")
    ArticleEditor
    edited = Queue.new
    deleting = Queue.new
    results = at_once(
      lambda do
        hook = sql_hook(/\AUPDATE `posts`/, on: :finish) do
          edited << true
          Timeout.timeout(15) { deleting.pop }
        end
        with_sql_hook(hook) do
          ArticleEditor.call(user: user, post_id: article.post_id, attributes: { header_image_key: tmp_image_key(user) })
        end
      end,
      lambda do
        Timeout.timeout(15) { edited.pop }
        hook = sql_hook(/\ASELECT.*FROM `posts`.*FOR UPDATE/m, on: :start) { deleting << true }
        with_sql_hook(hook) { PostDeletionService.call(user: user, post_id: article.post_id) }
      end
    )
    expect(results).to eq(%w[OK OK])
    expect(Post.exists?(article.post_id)).to be(false)
    expect(scheduled_s3_keys).to contain_exactly(article.header_image_key, *s3_copies.map { |request| request[:params][:key] })
  end

  it "編集のコピー中に退会してもデッドロックせず、旧画像とコピーを消す" do
    article = published_article(user: user, header_image_key: "articles/2026/12/old.webp")
    ArticleEditor
    result, copied = while_copying(
      -> { ArticleEditor.call(user: user, post_id: article.post_id, attributes: { header_image_key: tmp_image_key(user) }) },
      -> { AccountDeletionService.call(user: user) }
    )
    expect(result).to be_a(ApiError)
    expect(result.code).to eq("POST_NOT_FOUND")
    expect(User.exists?(user.id)).to be(false)
    expect(scheduled_s3_keys).to contain_exactly(article.header_image_key, *copied)
  end

  it "公開のコピー中にグループを退会すると409、投稿は残らずコピーを消す" do
    group = create(:group, owner: owner)
    create(:group_membership, group: group, user: user)
    ArticleCreator
    result, copied = while_copying(
      -> { publish(group_id: group.id, header_image_key: tmp_image_key(user)) },
      -> { GroupMembershipService.leave(user: user, group_id: group.id) }
    )
    expect(result).to be_a(ApiError)
    expect(result.code).to eq("NOT_GROUP_MEMBER")
    expect(Post.where(user: user)).to be_empty
    expect(scheduled_s3_keys).to contain_exactly(*copied)
    expect(copied.size).to eq(1)
  end
end
