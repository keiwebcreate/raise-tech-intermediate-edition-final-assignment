# 動画に残っている、撮った場所などの記録を ffmpeg で消す
# 映像と音は作り直さずに詰め直すだけ（-c copy）なので、画質は変わらない。残すのは映像1つと音1つだけ
class VideoCleaner
  TIME_LIMIT = 15 # 秒

  # from から to へ書き出す。できたら true、壊れていれば（時間切れを含む）false
  def self.call(from:, to:)
    _output, status = VideoCommand.run("ffmpeg", "-v", "quiet", "-nostdin", "-y",
                                       "-protocol_whitelist", "file", "-f", "mov", "-i", from,
                                       "-map", "0:V:0", "-map", "0:a:0?", "-c", "copy",
                                       "-map_metadata", "-1", "-map_chapters", "-1",
                                       "-fflags", "+bitexact", "-movflags", "+faststart", "-f", "mp4", to,
                                       seconds: TIME_LIMIT)
    status.success? == true # 強制終了のときは success? が nil なので、false にそろえる
  end
end
