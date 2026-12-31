# 投稿の動画（P-07。post.md 3.2）。MP4（H.264）・100MB まで・2分20秒まで
# 画面が S3 の一時置き場へ直接送り、投稿を保存するときに確かめてから、正式な場所へ置く
class PostVideo
  MAX_BYTES = 100.megabytes
  # 詰め直したあとの上限。書き出しの上限（VideoCommand）と同じ
  MAX_CLEANED_BYTES = VideoCommand::FILE_SIZE_LIMIT
  MAX_SECONDS = 140
  TYPE_MESSAGE = "MP4 の動画を選んでください"
  LIMIT_MESSAGE = "動画は100MB・2分20秒までです"
  CONTENT_TYPE = "video/mp4"

  # 決まりに合わない動画（message は上の2つのどちらか）
  class Rejected < StandardError; end

  # 動画を送る場所を作る。{ key:, uploadUrl: } を返す。大きさが決まりに合わなければ 422（size）
  def self.start_upload(user:, size:)
    raise ApiError.validation(field: "size", message: LIMIT_MESSAGE) unless size.is_a?(Integer) && size.between?(1, MAX_BYTES)

    key = "tmp/#{user.id}/#{SecureRandom.hex(16)}.mp4"
    { key: key, uploadUrl: MediaStorage.upload_url(key, content_type: CONTENT_TYPE, size: size) }
  end

  # 全体が「自分の一時置き場の動画のキー」の形か
  def self.own_key?(key, user:)
    key.is_a?(String) && key.match?(%r{\Atmp/#{user.id}/[0-9a-f]{32}\.mp4\z})
  end

  # 一時置き場から手元へ1回だけ落とし、確かめ、撮った場所などの記録を消して、正式な場所 to へ置く
  # 確かめたのと同じ手元のファイルを使うので、確かめたあとの差し替えはできない
  # 決まりに合わなければ Rejected。一時置き場にもうなければ MediaStorage::NotFound
  def self.store(tmp_key, to:)
    # ほかの動画の処理中なら、待たずに断る（S3 にも触らない）
    HeavyMedia::VIDEO.synchronize(wait: 0) { check_and_store(tmp_key, to: to) }
  end

  # store の中身。動画の席を持っている間に呼ぶ
  def self.check_and_store(tmp_key, to:)
    check_size(MediaStorage.size(tmp_key)) # 大きすぎるものは、落とさずに断る

    # どちらの一時ファイルも、途中で失敗してもブロックを出るときに消える
    Tempfile.create([ "upload", ".mp4" ]) do |original|
      MediaStorage.download(tmp_key, to: original.path)
      check_size(File.size(original.path))
      check_content(VideoInspector.call(original.path))

      Tempfile.create([ "cleaned", ".mp4" ]) do |cleaned|
        raise Rejected, TYPE_MESSAGE unless VideoCleaner.call(from: original.path, to: cleaned.path)

        check_size(File.size(cleaned.path), max_bytes: MAX_CLEANED_BYTES)
        File.open(cleaned.path, "rb") { |file| MediaStorage.put(key: to, body: file, content_type: CONTENT_TYPE) }
      end
    end
  end

  def self.check_size(bytes, max_bytes: MAX_BYTES)
    raise Rejected, TYPE_MESSAGE if bytes.zero?
    raise Rejected, LIMIT_MESSAGE if bytes > max_bytes
  end

  # 中身の確かめ（info は読めなければ nil）。MP4 でないもの（MOV は "qt  "・3GPP は "3g…"）と、H.264 でないものを断る
  def self.check_content(info)
    brand = info&.brand
    mp4 = brand.present? && !brand.start_with?("qt", "3g")
    h264 = info&.codecs.present? && info.codecs.all?("h264")
    raise Rejected, TYPE_MESSAGE unless mp4 && h264 && info.seconds&.positive?
    raise Rejected, LIMIT_MESSAGE if info.seconds > MAX_SECONDS
  end
  private_class_method :check_and_store, :check_size, :check_content
end
