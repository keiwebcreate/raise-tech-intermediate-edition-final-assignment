# 投稿の画像・動画の付け外し（post.md 3.2・7.2、database-design.md 7.4）。投稿を作る・直すで共通。
# 使い方：check で確かめる → copying の中で保存する（その中で replace を呼ぶ）
class PostMediaChange
  MAX_IMAGES = 4
  NOT_FOUND_MESSAGE = "画像・動画が見つかりません。選び直してください"
  ONE_VIDEO_MESSAGE = "動画は1本までです"

  # value は送られた media。nil は「送っていない」（付いている画像・動画はそのまま）、[] は「全部外す」
  def initialize(user:, value:)
    @user = user
    @value = value
    @copied = []
    @stored_videos = [] # 正式な場所に置けた動画の、一時置き場のキー
  end

  # キーはサーバーが付けた名前しか受けないので、画像か動画かは拡張子で決めてよい
  def self.video?(key)
    key.is_a?(String) && key.end_with?(".mp4")
  end

  # 行を、keys の順に入れ替える（1件ずつ変えると、並び順の一意とぶつかる）
  def self.replace(post, keys)
    # post_id を指して消すと、行がないときに索引のすき間をロックし、同時の追加どうしがデッドロックする。
    # 先に id を読み、あるときだけ id を指して消す。読み取りはロックなしでよい：
    # 編集は、呼ぶ前にトランザクションの最初の SQL で投稿の行をロックしている。新しい投稿は、まだほかの人から見えない
    ids = PostMedium.where(post_id: post.id).pluck(:id)
    PostMedium.where(id: ids).delete_all if ids.any?
    keys.each.with_index(1) do |key, position|
      PostMedium.create!(post: post, media_type: video?(key) ? "video" : "image", s3_key: key, position: position)
    end
    post.media.reset
  end

  # 誤りを post.errors に足す。existing は、今この投稿に付いているキー
  def check(post, existing)
    message = error_message(existing)
    post.errors.add(:media, message) if message
  end

  # 一時置き場の画像・動画を正式な場所へ置いて、付けたい順のキー（送っていなければ nil）をブロックに渡す。
  # 保存できなかったら、置いたファイルは使われないので消す。
  # 保存できたら、使い終わった一時置き場の動画を消す（同じ動画で、重い処理を何度もさせないように）
  def copying(post, existing)
    saved = false
    keys = @value&.map { |key| existing.include?(key) ? key : place(post, key) }
    result = yield keys
    saved = true
    S3ObjectsDeleteJob.schedule(@stored_videos) if @stored_videos.any?
    result
  ensure
    S3ObjectsDeleteJob.schedule(@copied) if !saved && @copied.any?
  end

  # 残すつもりのキーが、今もこの投稿のものかを確かめる（保存のロックの中で呼ぶ）
  def recheck(post, keys, current)
    reject(post) unless (keys - @copied - current).empty?
  end

  private

  # 上から順に見て、最初に当たった1つを返す
  def error_message(existing)
    return if @value.nil?
    return NOT_FOUND_MESSAGE unless @value.is_a?(Array)
    return too_many_message if @value.size > MAX_IMAGES
    return NOT_FOUND_MESSAGE unless @value.uniq.size == @value.size && @value.all? { |key| usable?(key, existing) }

    mix_message
  end

  def too_many_message
    @value.all? { |key| self.class.video?(key) } ? ONE_VIDEO_MESSAGE : "画像は4枚までです"
  end

  def mix_message
    videos = @value.count { |key| self.class.video?(key) }
    return if videos.zero?
    return "画像と動画は一緒に投稿できません" if videos < @value.size

    ONE_VIDEO_MESSAGE if videos > 1
  end

  # ★この投稿にあるキーか、全体が「自分の一時置き場の画像・動画のキー」の形のときだけ受ける
  # （他人のファイルや、ほかの場所を指させない）
  def usable?(key, existing)
    existing.include?(key) || TemporaryImage.own_key?(key, user: @user) || PostVideo.own_key?(key, user: @user)
  end

  # 一時置き場のファイルを正式な場所に置いて、そのキーを返す
  def place(post, tmp_key)
    video = self.class.video?(tmp_key)
    key = "posts/#{Time.current.strftime('%Y/%m')}/#{SecureRandom.hex(16)}.#{video ? 'mp4' : 'webp'}"
    video ? store_video(post, tmp_key, key) : copy_image(tmp_key, key)
    key
  rescue MediaStorage::NotFound
    reject(post) # 一時置き場のファイルは1日で消える（動画は、保存できたあとにも消す）
  end

  def copy_image(tmp_key, key)
    MediaStorage.copy(from: tmp_key, to: key)
    @copied << key
  end

  # 動画は、置いている途中の失敗でも消せるように、先にキーを覚える（ないキーを消しても S3 はエラーにしない）
  # ほかの失敗（道具が動かない・S3 の障害）はそのまま投げて 500 にし、一時置き場は残す
  def store_video(post, tmp_key, key)
    @copied << key
    PostVideo.store(tmp_key, to: key)
    @stored_videos << tmp_key
  rescue PostVideo::Rejected => error
    S3ObjectsDeleteJob.schedule([ tmp_key ]) # 決まりに合わない動画は、送り直せないので消す
    reject(post, error.message)
  end

  def reject(post, message = NOT_FOUND_MESSAGE)
    post.errors.add(:media, message)
    raise ActiveRecord::RecordInvalid, post
  end
end
