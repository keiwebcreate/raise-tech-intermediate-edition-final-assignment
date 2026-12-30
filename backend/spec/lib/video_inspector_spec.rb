require "rails_helper"

RSpec.describe "VideoInspector" do
  VideoHelpers::SAMPLES.each do |kind, options|
    it "本物の ffprobe で #{kind} の情報を返し、合否を決めない" do
      path = video_sample(kind) # 生成直後に独立した ffprobe で検証済み
      info = VideoInspector.call(path)

      expect(info).to be_a(VideoInspector::Info)
      expect(info.brand).to eq(options[:brand])
      expect(info.seconds).to be_within(0.2).of(options[:seconds])
      expect(info.codecs).to eq(options[:video] == false ? [] : [ options.fetch(:codec, "h264") ])
    end
  end

  [ "文字", "空", "途中" ].each do |kind|
    it "#{kind} のファイルは例外を出さず Info か nil" do
      Tempfile.create([ "unreadable", ".mp4" ]) do |file|
        file.binmode
        file.write(kind == "途中" ? File.binread(video_sample(:truncated)) : (kind == "空" ? "" : "動画ではない"))
        file.flush
        info = VideoInspector.call(file.path)
        expect(info.nil? || info.is_a?(VideoInspector::Info)).to be(true)
      end
    end
  end

  context "外部コマンドの境界" do
    let(:path) { "/tmp/a file; echo unsafe.mp4" }
    let(:payload) do
      { format: { duration: "2.5", tags: { major_brand: "iso5" } }, streams: [
        { codec_type: "video", codec_name: "h264", disposition: { attached_pic: 0 } },
        { codec_type: "video", codec_name: "mjpeg", disposition: { attached_pic: 1 } },
        { codec_type: "audio", codec_name: "aac" }
      ] }.to_json
    end

    def stub_exit(code, output = "")
      allow(Open3).to receive(:capture3).and_return([ output, "", instance_double(Process::Status, success?: code.zero?, exitstatus: code) ])
    end

    it "配列引数・PATHだけ・時間とメモリー上限・movとfile限定で実行する" do
      expect(Open3).to receive(:capture3) do |*args, **options|
        expect(VideoCommand::LOCK).to be_owned
        expect(args.shift).to eq("PATH" => ENV["PATH"])
        expect(args).to eq([ "timeout", "--kill-after=1", "10", "ffprobe", "-v", "quiet",
                            "-protocol_whitelist", "file", "-f", "mov", "-show_entries",
                            "format=duration:format_tags=major_brand:stream=codec_type,codec_name:stream_disposition=attached_pic",
                            "-of", "json", path ])
        expect(options).to include(unsetenv_others: true, rlimit_as: 1.gigabyte)
        [ payload, "", instance_double(Process::Status, success?: true, exitstatus: 0) ]
      end
      info = VideoInspector.call(path)
      expect([ info.brand, info.codecs, info.seconds ]).to eq([ "iso5", [ "h264" ], 2.5 ])
    end

    [ 1, 124, 137 ].each do |code|
      it "終了 #{code} は nil" do
        stub_exit(code)
        expect(VideoInspector.call(path)).to be_nil
      end
    end

    [ 125, 126, 127 ].each do |code|
      it "終了 #{code} は Unavailable" do
        stub_exit(code)
        expect { VideoInspector.call(path) }.to raise_error(VideoInspector::Unavailable)
      end
    end

    it "道具がなければ Unavailable" do
      allow(Open3).to receive(:capture3).and_raise(Errno::ENOENT)
      expect { VideoInspector.call(path) }.to raise_error(VideoInspector::Unavailable)
    end

    [ "{", "{}", '{"format":{"duration":"unknown"}}' ].each do |json|
      it "読めない JSON または長さ #{json} は nil または seconds が nil" do
        stub_exit(0, json)
        result = VideoInspector.call(path)
        expect(result.nil? || result.seconds.nil?).to be(true)
      end
    end
  end
end
