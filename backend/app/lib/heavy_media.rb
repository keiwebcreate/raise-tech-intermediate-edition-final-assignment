# メモリーを多く使う処理（画像の縮小・ffprobe・ffmpeg）の順番待ち。
# LOCK：どれも1つで約 1GB 使いうるので、プロセス全体で1つずつ（重なると本番のコンテナ〈2GB〉が止まる）
# VIDEO：動画は S3 との出し入れも長いので、始めから終わりまでを1本ずつ（Puma の3スレッドをふさがない）
# ★順番は VIDEO → LOCK。逆に取らない。DB のトランザクションの中で取らない
module HeavyMedia
  WAIT_SECONDS = 5

  # 待つ時間に上限のある鍵（Mutex は時間を決めて待てない）。取れなければ 429
  class Lock
    def initialize
      @seat = Thread::SizedQueue.new(1)
      @owner = nil
    end

    def synchronize(wait: WAIT_SECONDS)
      raise ThreadError, "鍵を持ったまま、もう一度取ろうとしました" if owned?
      raise ApiError.media_busy unless @seat.push(true, timeout: wait)

      begin
        @owner = Thread.current
        yield
      ensure
        @owner = nil # ★席を空ける前に消す（後だと、次の人の印を消してしまう）
        @seat.pop
      end
    end

    def owned? = @owner.equal?(Thread.current)
    def locked? = !@seat.empty?
  end

  LOCK = Lock.new
  VIDEO = Lock.new
end
