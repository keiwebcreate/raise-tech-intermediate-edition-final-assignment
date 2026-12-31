require "rails_helper"

RSpec.describe "PostVideo" do
  include ServerLimitsHelpers
  let(:user) { create(:user) }
  let(:key) { tmp_video_key(user) }
  let(:target) { "posts/2026/12/#{'b' * 32}.mp4" }
  let(:paths) { [] }
  let(:info) { VideoInspector::Info.new(brand: "isom", codecs: [ "h264" ], seconds: 2.0) }

  before do
    allow(Tempfile).to receive(:create).and_wrap_original do |original, *args, **options, &block|
      original.call(*args, **options) do |file|
        paths << file.path
        block.call(file)
      end
    end
    allow(MediaStorage).to receive(:size).with(key).and_return(1)
    allow(MediaStorage).to receive(:download).with(key, to: anything) do |_, to:|
      paths << to
      File.binwrite(to, "x")
    end
    allow(VideoInspector).to receive(:call).and_return(info)
    allow(VideoCleaner).to receive(:call) do |from:, to:|
      paths << from << to
      File.binwrite(to, "cleaned")
      true
    end
    allow(MediaStorage).to receive(:put)
  end

  after { expect(paths.uniq).to all(satisfy { |path| !File.exist?(path) }) }

  def store
    PostVideo.store(key, to: target)
  end

  def reject_with(message, cleaner_called: false)
    expect { store }.to raise_error(PostVideo::Rejected, message)
    expect(MediaStorage).not_to have_received(:put)
    expect(VideoCleaner).not_to have_received(:call) unless cleaner_called
  end

  it "別の動画が S3 の大きさを調べている間、2本目は S3 に触らずすぐ断る（#138）" do
    first_key = tmp_video_key(Struct.new(:id).new(user.id + 1), "c")
    with_video_in_progress(first_key) do |owner|
      started = Process.clock_gettime(Process::CLOCK_MONOTONIC)
      aggregate_failures do
        expect_media_busy { store }
        expect(Process.clock_gettime(Process::CLOCK_MONOTONIC) - started).to be < 0.3
        expect(owner).to be_alive
        expect(MediaStorage).not_to have_received(:size).with(key)
        expect(MediaStorage).not_to have_received(:download)
        expect(MediaStorage).not_to have_received(:put)
      end
    end
  end

  it "S3 の失敗のあとも次の動画を処理できる（#138）" do
    allow(MediaStorage).to receive(:size).with(key).and_raise(IOError, "一時障害")
    expect { store }.to raise_error(IOError, "一時障害")
    allow(MediaStorage).to receive(:size).with(key).and_return(1)
    store
    expect(MediaStorage).to have_received(:put).once
  end

  it "1回だけ落とし、その同じファイルを調べて加工し、開いたファイルを put する" do
    expect(MediaStorage).to receive(:download).with(key, to: anything).once do |_, to:|
      paths << to
      File.binwrite(to, "x")
    end
    expect(VideoInspector).to receive(:call) { |path| expect(path).to eq(paths.first); info }
    expect(VideoCleaner).to receive(:call) do |from:, to:|
      expect(from).to eq(paths.first)
      paths << to
      File.binwrite(to, "cleaned")
      true
    end
    expect(MediaStorage).to receive(:put) do |key:, body:, content_type:|
      expect(key).to eq(target)
      expect(content_type).to eq("video/mp4")
      expect(body).to be_a(File)
      expect(body.read).to eq("cleaned")
    end
    expect(MediaStorage.client).not_to receive(:copy_object)
    store
  end

  [ 0, 1, 100.megabytes, 100.megabytes + 1 ].each do |bytes|
    it "head_object の大きさ #{bytes} の境目" do
      allow(MediaStorage).to receive(:size).and_return(bytes)
      if bytes == 0 || bytes > 100.megabytes
        expect(MediaStorage).not_to receive(:download)
        expect(VideoInspector).not_to receive(:call)
        reject_with(bytes == 0 ? "MP4 の動画を選んでください" : "動画は100MB・2分20秒までです")
      else
        store
        expect(MediaStorage).to have_received(:put).once
      end
    end

    it "download 後の実際の大きさ #{bytes} の境目" do
      allow(MediaStorage).to receive(:download) do |_, to:|
        paths << to
        File.open(to, "wb") { |file| file.truncate(bytes) } # 疎なファイルで100MBをメモリーに載せない
      end
      if bytes == 0 || bytes > 100.megabytes
        expect(VideoInspector).not_to receive(:call)
        reject_with(bytes == 0 ? "MP4 の動画を選んでください" : "動画は100MB・2分20秒までです")
      else
        store
        expect(MediaStorage).to have_received(:put).once
      end
    end
  end

  it "加工後の上限は VideoCommand と同じ105MB" do
    expect(PostVideo::MAX_CLEANED_BYTES).to eq(105.megabytes)
    expect(PostVideo::MAX_CLEANED_BYTES).to eq(VideoCommand::FILE_SIZE_LIMIT)
  end

  [ 0, 1, 105.megabytes, 105.megabytes + 1 ].each do |bytes|
    it "VideoCleaner 成功後の実際の大きさ #{bytes} の境目" do
      allow(VideoCleaner).to receive(:call) do |from:, to:|
        paths << from << to
        File.open(to, "wb") { |file| file.truncate(bytes) } # 疎なファイルで105MBをメモリーに載せない
        true
      end

      if bytes == 0 || bytes > 105.megabytes
        aggregate_failures do
          reject_with(bytes == 0 ? "MP4 の動画を選んでください" : "動画は100MB・2分20秒までです", cleaner_called: true)
        end
      else
        store
        expect(MediaStorage).to have_received(:put).with(key: target, body: an_instance_of(File), content_type: "video/mp4").once
      end
      expect(VideoCleaner).to have_received(:call).once
    end
  end

  [ "isom", "iso5", "avc1", "qt  ", "3gp4", nil, "" ].each do |brand|
    it "brand #{brand.inspect} を判定する" do
      allow(VideoInspector).to receive(:call).and_return(VideoInspector::Info.new(brand: brand, codecs: [ "h264" ], seconds: 2.0))
      if %w[isom iso5 avc1].include?(brand)
        store
        expect(MediaStorage).to have_received(:put).once
      else
        reject_with("MP4 の動画を選んでください")
      end
    end
  end

  [ [], [ "mpeg4" ], [ "h264", "hevc" ] ].each do |codecs|
    it "映像 #{codecs.inspect} は種類の誤り" do
      allow(VideoInspector).to receive(:call).and_return(VideoInspector::Info.new(brand: "isom", codecs: codecs, seconds: 2.0))
      reject_with("MP4 の動画を選んでください")
    end
  end

  [ nil, 0, -1, 140.0, 140.01 ].each do |seconds|
    it "長さ #{seconds.inspect} の境目" do
      allow(VideoInspector).to receive(:call).and_return(VideoInspector::Info.new(brand: "isom", codecs: [ "h264" ], seconds: seconds))
      if seconds == 140.0
        store
        expect(MediaStorage).to have_received(:put).once
      else
        reject_with(seconds == 140.01 ? "動画は100MB・2分20秒までです" : "MP4 の動画を選んでください")
      end
    end
  end

  it "Inspector が nil なら種類の誤り" do
    allow(VideoInspector).to receive(:call).and_return(nil)
    reject_with("MP4 の動画を選んでください")
  end

  it "Cleaner が false なら種類の誤り" do
    allow(VideoCleaner).to receive(:call).and_return(false)
    reject_with("MP4 の動画を選んでください", cleaner_called: true)
  end

  [ :download, :inspect, :clean, :put ].each do |stage|
    it "#{stage} の例外でも一時ファイルを残さず、例外をそのまま渡す" do
      case stage
      when :download
        allow(MediaStorage).to receive(:download) { |_, to:| paths << to; File.binwrite(to, "partial"); raise IOError, "失敗" }
      when :inspect then allow(VideoInspector).to receive(:call).and_raise(IOError, "失敗")
      when :clean
        allow(VideoCleaner).to receive(:call) { |from:, to:| paths << from << to; File.binwrite(to, "partial"); raise IOError, "失敗" }
      when :put then allow(MediaStorage).to receive(:put).and_raise(IOError, "失敗")
      end
      expect { store }.to raise_error(IOError, "失敗")
      expect(paths).not_to be_empty
    end
  end
end

RSpec.describe "PostVideo のアップロード開始と所有キー" do
  let(:user) { create(:user) }

  it "開始時にmp4の自分のキーを作り、大きさと種類を署名部へ渡す" do
    expect(MediaStorage).to receive(:upload_url) do |key, content_type:, size:|
      expect(key).to match(%r{\Atmp/#{user.id}/[0-9a-f]{32}\.mp4\z})
      expect([ content_type, size ]).to eq([ "video/mp4", 123 ])
      "https://example.test/upload"
    end
    result = PostVideo.start_upload(user: user, size: 123)
    expect(result.keys).to contain_exactly(:key, :uploadUrl)
    expect(result[:uploadUrl]).to eq("https://example.test/upload")
    expect(result[:key]).to match(%r{\Atmp/#{user.id}/[0-9a-f]{32}\.mp4\z})
  end

  it "自分のキー全体だけを受け、他人・別の拡張子・接尾辞・不正型を断る" do
    key = tmp_video_key(user)
    expect(PostVideo.own_key?(key, user: user)).to be(true)
    [ tmp_video_key(create(:user)), tmp_image_key(user), "prefix/#{key}", "#{key}\n", "#{key}/..", key.upcase,
      "tmp/#{user.id}/#{'a' * 31}.mp4", "tmp/#{user.id}/#{'a' * 33}.mp4", nil, 1, [ key ] ].each do |bad|
      expect(PostVideo.own_key?(bad, user: user)).to be(false), bad.inspect
    end
  end
end
