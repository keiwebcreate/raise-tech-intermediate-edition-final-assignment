require "rails_helper"

# 画像を受ける共通の所の、メモリーの使いすぎを防ぐ決まり（post.md 7.1）
# 上限ぎりぎりの画像は1枚で約 1GB 使うので、同時に処理すると本番のコンテナ（2GB）が止まる
RSpec.describe TemporaryImage do
  Uploader = Struct.new(:id)

  let(:user) { Uploader.new(1) }
  let(:png) { picture(width: 20, height: 20).write_to_buffer(".png") }

  def file(data = png)
    ActionDispatch::Http::UploadedFile.new(tempfile: StringIO.new(data), filename: "a.png")
  end

  it "どの使い道の画像も、縮めるのは同時に1枚だけ" do
    inside = 0
    most = 0
    counter = Thread::Mutex.new
    allow(Vips::Image).to receive(:thumbnail_buffer).and_wrap_original do |original, *args, **options|
      counter.synchronize { most = [ most, inside += 1 ].max }
      sleep 0.05 # ほかのスレッドが入ってこられる時間を作る
      original.call(*args, **options).tap { counter.synchronize { inside -= 1 } }
    end
    MediaStorage.client # 接続はスレッドを作る前に用意しておく

    [ IconImage, CoverImage, PostImage, IconImage ].map { |image| Thread.new { image.upload(user: user, file: file) } }
                                                   .each(&:join)

    expect(most).to eq(1)
  end

  # Ruby が片付けるまで libvips のメモリーが残るので、次の画像の前に片付ける
  it "縮めたあとは、失敗しても、鍵を持ったまま片付けてから次へ進める" do
    events = []
    allow(Vips::Image).to receive(:thumbnail_buffer).and_wrap_original do |original, *args, **options|
      events << :shrink
      original.call(*args, **options)
    end
    # ruby-vips も自分で GC.start を呼ぶので、回数ではなく順番を見る
    allow(GC).to receive(:start).and_wrap_original do |original, **options|
      events << :gc if described_class::LOCK.owned?
      original.call(**options)
    end

    IconImage.upload(user: user, file: file)
    expect(events.values_at(0, -1)).to eq([ :shrink, :gc ])

    events.clear
    broken = Vips::Image.gaussnoise(200, 200).cast(:uchar).write_to_buffer(".png")
    expect { IconImage.upload(user: user, file: file(broken.byteslice(0, broken.bytesize / 2))) }.to raise_error(ApiError)
    expect(events.values_at(0, -1)).to eq([ :shrink, :gc ])

    expect(described_class::LOCK).not_to be_locked
  end

  it "libvips は、1枚を1つのスレッドで処理する" do
    expect(Vips.concurrency).to eq(1)
  end
end
