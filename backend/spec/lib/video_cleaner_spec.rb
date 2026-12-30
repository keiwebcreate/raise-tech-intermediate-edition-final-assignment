require "rails_helper"

RSpec.describe "VideoCleaner" do
  def cleaned(kind)
    source = video_sample(kind)
    Tempfile.create([ "cleaned", ".mp4" ]) do |file|
      expect(VideoCleaner.call(from: source, to: file.path)).to be(true)
      yield source, file.path
    end
  end

  it "元の位置情報と題名を、ffprobe とバイト列の両方から消す" do
    cleaned(:metadata) do |source, target|
      original = VideoHelpers.probe(source).fetch("format").fetch("tags")
      expect(original["location"]).to include("+35.6812+139.7671")
      expect(original["title"]).to eq("SECRETPLACE")
      expect(File.binread(source)).to include("loci", "SECRETPLACE")
      result = VideoHelpers.probe(target)
      expect(result.to_json).not_to include('"location', "SECRETPLACE", "+35.6812+139.7671")
      expect(File.binread(target)).not_to include("loci", "SECRETPLACE", "+35.6812+139.7671")
    end
  end

  [ :metadata, :rotated, :silent ].each do |kind|
    it "#{kind} の映像・音・長さ・向きを保つ" do
      cleaned(kind) do |source, target|
        before = VideoHelpers.probe(source)
        after = VideoHelpers.probe(target)
        expect(after["streams"].map { |stream| stream.values_at("codec_type", "codec_name", "width", "height") })
          .to eq(before["streams"].map { |stream| stream.values_at("codec_type", "codec_name", "width", "height") })
        rotations = ->(info) { info["streams"].flat_map { |stream| stream.fetch("side_data_list", []).filter_map { |data| data["rotation"] } } }
        expect(rotations.call(after)).to eq(rotations.call(before))
        expect(after["format"]["duration"].to_f).to be_within(0.05).of(before["format"]["duration"].to_f)
        # 圧縮したパケットそのものも同じ（再エンコードを見逃さない）。
        hashes = ->(path) { VideoHelpers.command("ffprobe", "-v", "error", "-show_packets", "-show_data_hash", "sha256",
                                                "-show_entries", "packet=stream_index,data_hash", "-of", "json", path) }
        expect(JSON.parse(hashes.call(target))).to eq(JSON.parse(hashes.call(source)))
      end
    end
  end

  it "壊れた動画は false" do
    Tempfile.create([ "output", ".mp4" ]) do |file|
      expect(VideoCleaner.call(from: video_sample(:truncated), to: file.path)).to be(false)
    end
  end

  it "書き出すファイルの上限は105MB" do
    expect(VideoCommand::FILE_SIZE_LIMIT).to eq(105.megabytes)
  end

  it "本物の ffmpeg が書き出し上限を超えたら Unavailable ではなく false" do
    source = video_sample(:metadata)
    stub_const("VideoCommand::FILE_SIZE_LIMIT", 1024)

    Tempfile.create([ "output", ".mp4" ]) do |file|
      expect(VideoCleaner.call(from: source, to: file.path)).to be(false)
      expect(File.size(file.path)).to be <= 1024
    end
  end

  it "配列引数・PATHだけ・時間とメモリーとファイル上限・付録を除去する引数で実行する" do
    expect(Open3).to receive(:capture3) do |*args, **options|
      expect(VideoCommand::LOCK).to be_owned
      expect(args.shift).to eq("PATH" => ENV["PATH"])
      expect(args).to eq([ "timeout", "--kill-after=1", "15", "ffmpeg", "-v", "quiet", "-nostdin", "-y",
                          "-protocol_whitelist", "file", "-f", "mov", "-i", "/tmp/source.mp4", "-map", "0:V:0",
                          "-map", "0:a:0?", "-c", "copy", "-map_metadata", "-1", "-map_chapters", "-1",
                          "-fflags", "+bitexact", "-movflags", "+faststart", "-f", "mp4", "/tmp/target.mp4" ])
      expect(options).to include(unsetenv_others: true, rlimit_as: 1.gigabyte, rlimit_fsize: 105.megabytes)
      [ "", "", instance_double(Process::Status, success?: true, exitstatus: 0) ]
    end
    expect(VideoCleaner.call(from: "/tmp/source.mp4", to: "/tmp/target.mp4")).to be(true)
  end

  [ 1, 124, 137, 153 ].each do |code|
    it "終了 #{code} は false" do
      allow(Open3).to receive(:capture3).and_return([ "", "", instance_double(Process::Status, success?: false, exitstatus: code) ])
      expect(VideoCleaner.call(from: "source", to: "target")).to be(false)
    end
  end

  [ 125, 126, 127 ].each do |code|
    it "終了 #{code} は Unavailable" do
      allow(Open3).to receive(:capture3).and_return([ "", "", instance_double(Process::Status, success?: false, exitstatus: code) ])
      expect { VideoCleaner.call(from: "source", to: "target") }.to raise_error(VideoCommand::Unavailable)
    end
  end

  it "道具がなければ Unavailable" do
    allow(Open3).to receive(:capture3).and_raise(Errno::ENOENT)
    expect { VideoCleaner.call(from: "source", to: "target") }.to raise_error(VideoCommand::Unavailable)
  end
end
