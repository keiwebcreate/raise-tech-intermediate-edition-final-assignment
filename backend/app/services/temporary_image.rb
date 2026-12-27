# 送られた画像を確かめ、縮めて WebP にし、一時置き場に置く（post.md 7.1）。
# 元の画像は残さない。投稿や本棚の記録を保存するときに、正式な場所へ写す。
# 使う所ごとに違うのは、受ける種類・縮める大きさ・文言だけ（CoverImage・PostImage）
class TemporaryImage
  MAX_BYTES = 5.megabytes
  MAX_PIXELS = 60_000_000

  def initialize(types:, width:, height:, type_message:, size_message:)
    @types = types
    @width = width
    @height = height
    @type_message = type_message
    @size_message = size_message
  end

  # { key:, url: } を返す。だめな画像は 422（file）
  def upload(user:, file:)
    webp = shrink(read(file))
    key = "tmp/#{user.id}/#{SecureRandom.hex(16)}.webp"
    MediaStorage.put(key: key, body: webp, content_type: "image/webp")
    { key: key, url: MediaStorage.url(key) }
  end

  private

  def read(file)
    reject(@type_message) unless file.is_a?(ActionDispatch::Http::UploadedFile)
    reject(@size_message) if file.size > MAX_BYTES
    data = file.read
    # ファイル名や Content-Type は信じず、中身で見分ける（N-29）
    reject(@type_message) unless @types.include?(Marcel::MimeType.for(StringIO.new(data)))
    data
  end

  def shrink(data)
    # ここで読むのは画像の頭の部分だけ。大きすぎるものは、全体を広げる前に断る
    header = Vips::Image.new_from_buffer(data, "")
    reject("画像の縦横が大きすぎます") if header.width * header.height > MAX_PIXELS

    # thumbnail は向き（Exif）を直す。小さい画像は大きくしない。動く GIF は1コマ目だけを読む
    # 色の情報（iPhone の写真の Display P3 など）は下で消すので、export_profile で先に sRGB の値へ直す（指定しないと色がくすむ）
    # 途中で切れた画像を断る指定は、読み込みの側（option_string）で渡す（fail_on を直接渡しても JPEG では効かない）
    Vips::Image.thumbnail_buffer(data, @width, height: @height, size: :down, export_profile: "srgb",
                                               option_string: "fail_on=truncated")
               .write_to_buffer(".webp", keep: :none) # 位置情報などの付録は残さない
  rescue Vips::Error
    # 壊れた画像・途中で切れた画像
    reject(@type_message)
  end

  def reject(message)
    raise ApiError.validation(field: "file", message: message)
  end
end
