require "rails_helper"

RSpec.describe "画像と動画の重い処理" do
  include ServerLimitsHelpers

  describe "待ち時間の上限（#138）" do
    before { stub_const("HeavyMedia::WAIT_SECONDS", 0.05) }

    [ :video, :image ].each do |kind|
      it "#{kind} は時間切れで断り、中身を呼ばず、他人の鍵を解放しない" do
        status = instance_double(Process::Status, exitstatus: 0)
        allow(Open3).to receive(:capture3).and_return([ "ok", "", status ])
        allow(Vips::Image).to receive(:thumbnail_buffer).and_call_original
        png = picture(width: 20, height: 20).write_to_buffer(".png")
        file = ActionDispatch::Http::UploadedFile.new(tempfile: StringIO.new(png), filename: "a.png")
        uploader = Struct.new(:id).new(1)
        MediaStorage.client
        with_media_lock do |owner|
          started = Process.clock_gettime(Process::CLOCK_MONOTONIC)
          aggregate_failures do
            expect_media_busy do
              kind == :video ? VideoCommand.run("ffprobe", seconds: 10) : IconImage.upload(user: uploader, file: file)
            end
            elapsed = Process.clock_gettime(Process::CLOCK_MONOTONIC) - started
            expect(elapsed).to be >= 0.04
            expect(elapsed).to be < 0.8
            expect(HeavyMedia::LOCK).to be_locked
            expect(owner).to be_alive
            expect(Open3).not_to have_received(:capture3)
            expect(Vips::Image).not_to have_received(:thumbnail_buffer)
          end
        end
        expect(HeavyMedia::LOCK).not_to be_locked
      end
    end

    it "入れ子は ThreadError で、外側を抜けたら次に使える" do
      expect { HeavyMedia::LOCK.synchronize { HeavyMedia::LOCK.synchronize { raise "到達しない" } } }
        .to raise_error(ThreadError)
      expect(HeavyMedia::LOCK).not_to be_locked
      expect(HeavyMedia::LOCK.synchronize { :next }).to eq(:next)
    end
  end
  it "画像と動画は同じ1つの鍵を使う" do
    expect(TemporaryImage::LOCK).to equal(VideoCommand::LOCK)
  end

  it "画像と動画を同時に動かしても、重い処理の中にいるのは最大1つ" do
    inside = 0
    most = 0
    counts = Hash.new(0)
    counter = Thread::Mutex.new
    measure = lambda do |kind, &work|
      counter.synchronize do
        counts[kind] += 1
        most = [ most, inside += 1 ].max
      end
      begin
        sleep 0.1 # 既存の画像の排他テストと同様に、ほかのスレッドが入る時間を作る
        work.call
      ensure
        counter.synchronize { inside -= 1 }
      end
    end
    allow(Vips::Image).to receive(:thumbnail_buffer).and_wrap_original do |original, *args, **options|
      measure.call(:image) { original.call(*args, **options) }
    end
    status = instance_double(Process::Status, exitstatus: 0)
    allow(Open3).to receive(:capture3) { measure.call(:video) { [ "ok", "", status ] } }
    png = picture(width: 20, height: 20).write_to_buffer(".png")
    user = Struct.new(:id).new(1)
    MediaStorage.client
    IconImage::INTAKE # スレッドを始める前に読み込む
    VideoCommand::LOCK
    start = Queue.new

    threads = [ :image, :video, :image, :video ].map do |kind|
      Thread.new do
        start.pop
        if kind == :image
          file = ActionDispatch::Http::UploadedFile.new(tempfile: StringIO.new(png), filename: "a.png")
          IconImage.upload(user: user, file: file)
        else
          VideoCommand.run("ffprobe", seconds: 10)
        end
      end
    end
    threads.length.times { start << true }
    # 1つが失敗しても、ほかのスレッドを残さずに回収する
    threads.each { |thread| thread.join rescue nil }
    threads.each(&:value)

    expect(counts).to eq(image: 2, video: 2)
    expect(most).to eq(1)
  end

  it "動画の処理が例外になっても鍵を解放し、次の動画を処理できる" do
    allow(Open3).to receive(:capture3).and_raise(Errno::ENOENT)

    expect { VideoCommand.run("ffprobe", seconds: 10) }.to raise_error(VideoCommand::Unavailable)
    expect(VideoCommand::LOCK).not_to be_locked

    status = instance_double(Process::Status, exitstatus: 0)
    allow(Open3).to receive(:capture3).and_return([ "ok", "", status ])
    expect(VideoCommand.run("ffprobe", seconds: 10)).to eq([ "ok", status ])
    expect(VideoCommand::LOCK).not_to be_locked
  end
end
