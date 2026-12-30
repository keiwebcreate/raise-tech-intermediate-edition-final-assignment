# 動画の中身を ffprobe で調べる。合否は決めない（決めるのは PostVideo）
class VideoInspector
  Unavailable = VideoCommand::Unavailable
  # brand はファイルの頭にある種類の印（"isom"・"qt  " など。前後の空白も含む）
  # codecs は映像の形式の並び（表紙の絵は数えない）。seconds は長さ
  Info = Data.define(:brand, :codecs, :seconds)

  TIME_LIMIT = 10 # 秒
  ENTRIES = "format=duration:format_tags=major_brand:stream=codec_type,codec_name:stream_disposition=attached_pic"

  # 読めないファイル・時間切れは nil
  def self.call(path)
    # -f mov は MP4・MOV の読み方に固定し、-protocol_whitelist file は外への通信をさせない指定
    output, status = VideoCommand.run("ffprobe", "-v", "quiet", "-protocol_whitelist", "file", "-f", "mov",
                                      "-show_entries", ENTRIES, "-of", "json", path, seconds: TIME_LIMIT)
    return unless status.success?

    build(JSON.parse(output))
  rescue JSON::ParserError
    nil
  end

  def self.build(json)
    videos = json.fetch("streams", []).select do |stream|
      stream["codec_type"] == "video" && stream.dig("disposition", "attached_pic").to_i.zero?
    end
    Info.new(brand: json.dig("format", "tags", "major_brand"),
             codecs: videos.map { |stream| stream["codec_name"] },
             seconds: Float(json.dig("format", "duration"), exception: false))
  end
  private_class_method :build
end
