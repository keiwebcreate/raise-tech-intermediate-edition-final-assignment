require_relative "group_posts_helpers" # support は名前の順に読むので、先に読み込む

# 退会（#107）の spec でだけ include する補助。
# 実装のクラス名に頼るのは呼び出しの所だけにして、ここは SQL と DB の中身だけを見る
module AccountDeletionHelpers
  include GroupPostsHelpers

  # users を指す外部キー（表と列）。増えたら、下の文を出してテストが落ちる
  USER_REFERENCES = [
    %w[article_drafts user_id],
    %w[bookshelf_entries user_id], %w[comment_likes user_id], %w[comments user_id],
    %w[event_participations user_id], %w[follows follower_id], %w[follows following_id],
    %w[group_memberships user_id], %w[groups owner_id], %w[notifications actor_id],
    %w[notifications recipient_id], %w[post_likes user_id], %w[posts user_id], %w[refresh_tokens user_id], %w[reposts user_id]
  ].freeze

  NEW_REFERENCE_MESSAGE = "users を指す外部キーが変わりました。退会（docs/plan/107-account-deletion-api.md）の " \
                          "3 の「自分の行が指しているもの」の①〜④、4 の消す順、S3 のキーに足すかを確かめ、" \
                          "AccountDeletionHelpers::USER_REFERENCES とテストの準備にも足してください".freeze

  USERS_LOCK = /\ASELECT\b.*\bFROM `users`.*\bFOR UPDATE\b/m

  # start と finish の両方を持つと、SQL を実行する直前にも呼んでもらえる。
  # 作ったスレッドの SQL だけに反応する（ブロックの中で別の接続を使っても、呼び直さない）
  class SqlHook
    attr_reader :count

    def initialize(pattern, on:, &block)
      @pattern = pattern
      @on = on
      @block = block
      @thread = Thread.current
      @count = 0
    end

    def start(_name, _id, payload)
      run(payload) if @on == :start
    end

    def finish(_name, _id, payload)
      run(payload) if @on == :finish
    end

    private

    def run(payload)
      return unless Thread.current == @thread && !payload[:cached] && payload[:sql].match?(@pattern)

      @count += 1
      # やり直しに上限がない実装で、テストが終わらなくなるのを防ぐ
      raise "同じ SQL が #{@count} 回流れました（やり直しが止まっていません）" if @count > 10

      @block&.call(@count)
    end
  end

  # pattern の SQL の直前（:start）か直後（:finish）にブロックを呼びながら work を実行する。呼んだ回数は hook.count
  def sql_hook(pattern, on: :start, &block)
    SqlHook.new(pattern, on: on, &block)
  end

  def with_sql_hook(hook, &work)
    ActiveSupport::Notifications.subscribed(hook, "sql.active_record", &work)
  end

  # 別の接続で実行して確定させる（use_transactional_tests = false の spec で使う）。ロックを待ち続けない
  def on_another_connection
    thread = Thread.new do
      ActiveRecord::Base.connection_pool.with_connection do |connection|
        connection.execute("SET SESSION innodb_lock_wait_timeout = 5")
        begin
          yield connection
        ensure
          connection.execute("SET SESSION innodb_lock_wait_timeout = DEFAULT")
        end
      end
    end
    raise "別の接続の処理が終わりません" unless thread.join(20)

    thread.value
  end

  # ids のうち、今ほかの接続がロックしていないもの（別の接続から呼ぶ）
  def unlocked_ids(connection, table, ids)
    connection.select_values(
      "SELECT id FROM #{connection.quote_table_name(table)} WHERE id IN (#{ids.map(&:to_i).join(', ')}) " \
      "FOR UPDATE SKIP LOCKED"
    )
  end

  # そろってから同時に始めて、それぞれの結果（"OK"・ApiError の code・そのほかの例外）を返す
  def at_once(*jobs)
    ready = Queue.new
    start = Queue.new
    threads = jobs.map do |job|
      Thread.new do
        ActiveRecord::Base.connection_pool.with_connection do
          ready << true
          start.pop
          job.call
          "OK"
        rescue ApiError => error
          error.code
        rescue StandardError => error
          error # デッドロックなどを握りつぶさず、本体の expect で失敗させる
        end
      end
    end
    jobs.size.times { ready.pop }
    jobs.size.times { start << true }
    threads.each(&:join)
    threads.map(&:value)
  ensure
    threads&.each(&:join)
  end

  def user_foreign_keys
    connection = ActiveRecord::Base.connection
    connection.tables.flat_map do |table|
      connection.foreign_keys(table).select { |key| key.to_table == "users" }.map { |key| [ table, key.column ] }
    end.sort
  end

  # その人を指す行の数（表.列 ごと）。users の行も入れる
  def user_row_counts(user_id)
    Prosopite.pause do
      connection = ActiveRecord::Base.connection
      counts = user_foreign_keys.to_h do |table, column|
        sql = "SELECT COUNT(*) FROM #{connection.quote_table_name(table)} " \
              "WHERE #{connection.quote_column_name(column)} = #{user_id.to_i}"
        [ "#{table}.#{column}", connection.select_value(sql).to_i ]
      end
      counts.merge("users.id" => User.where(id: user_id).count)
    end
  end

  def expect_user_gone(user_id)
    expect(user_row_counts(user_id).reject { |_, count| count.zero? }).to eq({})
  end

  def table_counts
    connection = ActiveRecord::Base.connection
    (connection.tables - %w[schema_migrations ar_internal_metadata]).sort.to_h do |table|
      [ table, connection.select_value("SELECT COUNT(*) FROM #{connection.quote_table_name(table)}").to_i ]
    end
  end

  # use_transactional_tests = false の spec の片付け。user_ids は、そのテストで作った人すべて。
  # 深い返信は連鎖削除（15段まで）で消せないので、コメントは id の大きい順に先に消す
  def cleanup_accounts(user_ids)
    group_ids = Group.where(owner_id: user_ids).ids
    post_ids = Post.where(user_id: user_ids).or(Post.where(group_id: group_ids)).ids
    Notification.where(recipient_id: user_ids).or(Notification.where(actor_id: user_ids)).delete_all
    Comment.where(post_id: post_ids).order(id: :desc).delete_all
    Post.where(id: post_ids).delete_all
    Group.where(id: group_ids).delete_all
    User.where(id: user_ids).delete_all
  end

  # 予約された S3 のキー（test の ActiveJob のアダプターから読む）
  def scheduled_s3_keys
    ActiveJob::Base.queue_adapter.enqueued_jobs
                   .select { |job| job[:job] == S3ObjectsDeleteJob }
                   .flat_map { |job| job[:args].first }
  end

  # 本番のログレベル（info）で出るものを全部集める
  def capture_info_log
    io = StringIO.new
    logger = ActiveSupport::Logger.new(io, level: :info)
    Rails.logger.broadcast_to(logger)
    yield
    io.string.dup.force_encoding(Encoding::UTF_8)
  ensure
    Rails.logger.stop_broadcasting_to(logger)
  end
end
