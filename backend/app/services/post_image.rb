# 投稿の画像（P-01。post.md 3.2・7.1）。横 1600px より大きければ縮めた WebP。動く GIF は1コマ目だけ
# 投稿を保存するときに、正式な場所へ写す
class PostImage
  WIDTH = 1600
  MAX_HEIGHT = 16_383 # WebP の1辺の上限。横だけで縮めると、とても縦長の画像を保存できない
  MESSAGE = "JPEG・PNG・WebP・GIF の画像を選んでください"

  INTAKE = TemporaryImage.new(types: %w[image/jpeg image/png image/webp image/gif], width: WIDTH, height: MAX_HEIGHT,
                              type_message: MESSAGE, size_message: "画像は1枚5MBまでです")

  def self.upload(user:, file:)
    INTAKE.upload(user: user, file: file)
  end
end
