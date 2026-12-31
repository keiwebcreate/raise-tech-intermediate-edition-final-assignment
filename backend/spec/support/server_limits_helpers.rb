# #138 の競合は DB を触らないスレッドで作る。現行 Mutex でも最長1秒で解放する。
module ServerLimitsHelpers
  def with_media_lock
    ready = Queue.new
    release = Queue.new
    owner = Thread.new do
      HeavyMedia::LOCK.synchronize do
        ready << true
        release.pop(timeout: 1)
        HeavyMedia::LOCK.owned?
      end
    end
    raise "鍵を取るスレッドが始まりませんでした" unless ready.pop(timeout: 1)

    yield owner
  ensure
    release << true
    owner&.join
    owner&.value
  end

  def stub_video_processing
    allow(MediaStorage).to receive(:size).and_return(1)
    allow(MediaStorage).to receive(:download) { |_, to:| File.binwrite(to, "x") }
    allow(VideoInspector).to receive(:call)
      .and_return(VideoInspector::Info.new(brand: "isom", codecs: [ "h264" ], seconds: 2))
    allow(VideoCleaner).to receive(:call) { |to:, **| File.binwrite(to, "cleaned"); true }
    allow(MediaStorage).to receive(:put)
  end

  def with_video_in_progress(key)
    ready = Queue.new
    release = Queue.new
    allow(MediaStorage).to receive(:size).with(key) do
      ready << true
      release.pop(timeout: 1)
      raise IOError, "競合を作る動画を終了"
    end
    owner = Thread.new do
      PostVideo.store(key, to: "posts/2026/12/holder.mp4")
    rescue IOError => error
      raise unless error.message == "競合を作る動画を終了"
    end
    raise "動画処理が始まりませんでした" unless ready.pop(timeout: 1)

    yield owner
  ensure
    release << true
    owner&.join
    owner&.value
  end

  def expect_media_busy
    expect { yield }.to raise_error(ApiError) do |error|
      expect(error.code).to eq("MEDIA_BUSY")
      expect(error.status).to eq(:too_many_requests)
      expect(error.message).to eq("ただいま混み合っています。少し待ってから、もう一度お試しください")
      expect(error.errors).to eq([])
    end
  end
end
