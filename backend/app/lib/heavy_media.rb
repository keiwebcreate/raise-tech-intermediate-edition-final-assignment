# メモリーを多く使う処理（画像の縮小・ffprobe・ffmpeg）の鍵。プロセス全体で1つずつにする。
# どれも1つで約 1GB 使いうるので、重なると本番のコンテナ（2GB）が止まる。
# ★鍵を持ったまま、もう一度取らない（ThreadError になる）
module HeavyMedia
  LOCK = Thread::Mutex.new
end
