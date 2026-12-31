# 送られた画像を確かめ、縮めて WebP にし、一時置き場に置く（post.md 7.1）。
# 元の画像は残さない。投稿や本棚の記録を保存するときに、正式な場所へ写す。
# 使う所ごとに違うのは、受ける種類・縮め方・文言だけ（CoverImage・PostImage・IconImage）
class TemporaryImage
  MAX_BYTES = 5.megabytes
  MAX_PIXELS = 60_000_000
  # 1辺の上限（JPEG で作れる最大）。画素の数が上限内でも、1辺がとても長い PNG（10,000,000×6 で約 170KB）は、
  # 縮めるときにメモリーを使い切って Rails が止まる
  MAX_SIDE = 65_535
  # 縮めるのは、画像と動画の処理を通して、プロセス全体で1つずつ（どの使い道の画像も、同じ鍵）。
  # 上限ぎりぎりの画像は1枚で約 1GB 使うので、重なると本番のコンテナ（2GB）がメモリーを使い切って止まる
  LOCK = HeavyMedia::LOCK

  # 全体が「自分の一時置き場のキー」の形か。保存するときは、これを通ったキーだけを使う
  # （他人の画像や、ほかの場所を指させない）
  def self.own_key?(key, user:)
    key.is_a?(String) && key.match?(%r{\Atmp/#{user.id}/[0-9a-f]{32}\.webp\z})
  end

  # 一時置き場から、正式な場所（directory）へ写して、新しいキーを返す。
  # もうなければ MediaStorage::NotFound（一時置き場のファイルは1日で消える）
  def self.copy(tmp_key, directory:)
    "#{directory}/#{SecureRandom.hex(16)}.webp".tap { |key| MediaStorage.copy(from: tmp_key, to: key) }
  end

  # square: true は、真ん中を正方形に切り取り、width の大きさにそろえる（小さい画像は広げる）
  def initialize(types:, width:, height:, type_message:, size_message:, square: false)
    @types = types
    @width = width
    @height = height
    @type_message = type_message
    @size_message = size_message
    @square = square
  end

  # { key:, url: } を返す。だめな画像は 422（file）
  def upload(user:, file:)
    webp = shrink_one_at_a_time(read(file))
    key = "tmp/#{user.id}/#{SecureRandom.hex(16)}.webp"
    MediaStorage.put(key: key, body: webp, content_type: "image/webp")
    { key: key, url: MediaStorage.url(key) }
  end

  private

  # Ruby が片付けるまで libvips のメモリーが残るので、次の画像を始める前に GC で片付ける
  # （片付けないと、1枚ずつでも、続けて送られるとメモリーを使い切る）
  def shrink_one_at_a_time(data)
    LOCK.synchronize do
      shrink(data)
    ensure
      GC.start
    end
  end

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
    reject("画像の縦横が大きすぎます") if too_large?(header)

    # thumbnail は向き（Exif）を直してから、切り取る。小さい画像は大きくしない。動く GIF は1コマ目だけを読む
    # 色の情報（iPhone の写真の Display P3 など）は下で消すので、export_profile で先に sRGB の値へ直す（指定しないと色がくすむ）
    # 途中で切れた画像を断る指定は、読み込みの側（option_string）で渡す（fail_on を直接渡しても JPEG では効かない）
    # ★size: :down を外さない。正方形に切るときに外すと、数 KB の細長い画像（60000×3 など）を
    #   切り取る前に何万倍にも広げようとして、メモリーを使い切って Rails が止まる
    crop = @square ? { crop: :centre } : {}
    image = Vips::Image.thumbnail_buffer(data, @width, height: @height, size: :down, export_profile: "srgb",
                                                       option_string: "fail_on=truncated", **crop)
    image = enlarge_to_square(image) if @square
    image.write_to_buffer(".webp", keep: :none) # 位置情報などの付録は残さない
  rescue Vips::Error
    # 壊れた画像・途中で切れた画像
    reject(@type_message)
  end

  def too_large?(header)
    header.width * header.height > MAX_PIXELS || [ header.width, header.height ].max > MAX_SIDE
  end

  # ここに来る画像は、縦も横も @width 以下。足りないときだけ、真ん中の正方形を切ってから広げる
  # （切る前に広げないので、細長い画像でもメモリーを使わない）
  def enlarge_to_square(image)
    return image if image.width == @width && image.height == @width

    side = [ image.width, image.height ].min
    image.crop((image.width - side) / 2, (image.height - side) / 2, side, side)
         .thumbnail_image(@width, height: @width)
  end

  def reject(message)
    raise ApiError.validation(field: "file", message: message)
  end
end
