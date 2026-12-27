# アイコンの画像（PF-02。profile.md 3.2・post.md 7.1）。真ん中を正方形に切り取った 400×400px の WebP
# プロフィールを保存するときに、ProfileUpdater が正式な場所へ写す
class IconImage
  SIDE = 400
  MESSAGE = "JPEG・PNG・WebP の画像を選んでください"

  INTAKE = TemporaryImage.new(types: %w[image/jpeg image/png image/webp], width: SIDE, height: SIDE, square: true,
                              type_message: MESSAGE, size_message: "画像は5MBまでです")

  def self.upload(user:, file:)
    INTAKE.upload(user: user, file: file)
  end
end
