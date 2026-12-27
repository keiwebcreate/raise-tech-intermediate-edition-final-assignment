# 本の表紙の画像（BK-09。book.md 4.4・post.md 7.1）。長い辺 600px の WebP
# 本棚の記録を保存するときに、BookshelfRecorder が正式な場所へ写す
class CoverImage
  LONG_SIDE = 600
  MESSAGE = "JPEG・PNG・WebP の画像を選んでください"

  INTAKE = TemporaryImage.new(types: %w[image/jpeg image/png image/webp], width: LONG_SIDE, height: LONG_SIDE,
                              type_message: MESSAGE, size_message: "画像は5MBまでです")

  def self.upload(user:, file:)
    INTAKE.upload(user: user, file: file)
  end
end
