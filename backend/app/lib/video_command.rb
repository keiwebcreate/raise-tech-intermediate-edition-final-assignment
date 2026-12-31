require "open3"

# ffprobe・ffmpeg を流す共通の所（VideoInspector・VideoCleaner が使う）
# 利用者が送ったファイルを読ませるので、時間とメモリーに上限をつけ、秘密の環境変数を渡さない
class VideoCommand
  # 道具がない・動かせない（利用者のせいではないので 500 になる）
  class Unavailable < StandardError; end

  # 同時に流すのは、画像と動画の処理を通して、プロセス全体で1つ（S3 から落とす・上げる間は持たない）
  LOCK = HeavyMedia::LOCK
  MEMORY_LIMIT = 1.gigabyte
  # 書き出すファイルの大きさの上限。詰め直しで少し増えても正しい動画が通るよう、100MB より少し大きくする
  FILE_SIZE_LIMIT = 105.megabytes
  # timeout がコマンドを流せなかったときの終了コード（125：timeout の失敗・126：実行できない・127：ない）
  UNAVAILABLE_CODES = [ 125, 126, 127 ].freeze

  # command は配列の要素ごとに渡す（シェルを通さない）。[ 標準出力, 終了の状態 ] を返す
  def self.run(*command, seconds:)
    stdout, _stderr, status = LOCK.synchronize do
      Open3.capture3({ "PATH" => ENV["PATH"] }, "timeout", "--kill-after=1", seconds.to_s, *command,
                     unsetenv_others: true, rlimit_as: MEMORY_LIMIT, rlimit_fsize: FILE_SIZE_LIMIT)
    end
    raise Unavailable, "#{command.first} を実行できません" if UNAVAILABLE_CODES.include?(status.exitstatus)

    [ stdout, status ]
  rescue Errno::ENOENT
    raise Unavailable, "#{command.first} がありません"
  end
end
