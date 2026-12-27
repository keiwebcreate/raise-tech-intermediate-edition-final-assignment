# libvips が「安全と確かめていない」とする読み込み方（ImageMagick 経由など）を使わせない。
# 利用者が送った画像を開くため
Vips.block_untrusted(true)
# 1枚の画像を1つのスレッドで処理する。本番は 1 vCPU・2GB なので、スレッドを増やしても速くならず、
# スレッドごとに持つ作業用のメモリーだけが増える（とても横長の画像で、約 1.8GB が約 1GB になる）
Vips.concurrency_set(1)
