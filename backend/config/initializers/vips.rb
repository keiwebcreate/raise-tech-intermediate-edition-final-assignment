# libvips が「安全と確かめていない」とする読み込み方（ImageMagick 経由など）を使わせない。
# 利用者が送った画像を開くため
Vips.block_untrusted(true)
