# 投稿の画像の付け外し（post.md 3.2・7.2、database-design.md 7.4）。投稿を作る・直すで共通。
# 使い方：check で確かめる → copying の中で保存する（その中で replace を呼ぶ）
class PostMediaChange
  MAX_IMAGES = 4
  NOT_FOUND_MESSAGE = "画像・動画が見つかりません。選び直してください"

  # value は送られた media。nil は「送っていない」（付いている画像はそのまま）、[] は「全部外す」
  def initialize(user:, value:)
    @user = user
    @value = value
    @copied = []
  end

  # 行を、keys の順に入れ替える（1件ずつ変えると、並び順の一意とぶつかる）
  def self.replace(post, keys)
    # post_id を指して消すと、行がないときに索引のすき間をロックし、同時の追加どうしがデッドロックする。
    # 先に id を読み、あるときだけ id を指して消す。読み取りはロックなしでよい：
    # 編集は、呼ぶ前にトランザクションの最初の SQL で投稿の行をロックしている。新しい投稿は、まだほかの人から見えない
    ids = PostMedium.where(post_id: post.id).pluck(:id)
    PostMedium.where(id: ids).delete_all if ids.any?
    keys.each.with_index(1) do |key, position|
      PostMedium.create!(post: post, media_type: "image", s3_key: key, position: position)
    end
    post.media.reset
  end

  # 誤りを post.errors に足す。existing は、今この投稿に付いているキー
  def check(post, existing)
    message = error_message(existing)
    post.errors.add(:media, message) if message
  end

  # 一時置き場の画像を正式な場所へ写して、付けたい順のキー（送っていなければ nil）をブロックに渡す。
  # 保存できなかったら、写したファイルは使われないので消す
  def copying(post, existing)
    saved = false
    keys = @value&.map { |key| existing.include?(key) ? key : copy(post, key) }
    result = yield keys
    saved = true
    result
  ensure
    S3ObjectsDeleteJob.schedule(@copied) if !saved && @copied.any?
  end

  # 残すつもりのキーが、今もこの投稿のものかを確かめる（保存のロックの中で呼ぶ）
  def recheck(post, keys, current)
    reject(post) unless (keys - @copied - current).empty?
  end

  private

  def error_message(existing)
    return if @value.nil?
    return NOT_FOUND_MESSAGE unless @value.is_a?(Array)
    return "画像は4枚までです" if @value.size > MAX_IMAGES

    NOT_FOUND_MESSAGE unless @value.uniq.size == @value.size && @value.all? { |key| usable?(key, existing) }
  end

  # ★この投稿にあるキーか、全体が「自分の一時置き場の画像のキー」の形のときだけ受ける
  # （他人の画像や、ほかの場所を指させない）
  def usable?(key, existing)
    key.is_a?(String) && (existing.include?(key) || key.match?(%r{\Atmp/#{@user.id}/[0-9a-f]{32}\.webp\z}))
  end

  def copy(post, tmp_key)
    key = "posts/#{Time.current.strftime('%Y/%m')}/#{SecureRandom.hex(16)}.webp"
    MediaStorage.copy(from: tmp_key, to: key)
    @copied << key
    key
  rescue MediaStorage::NotFound
    reject(post) # 一時置き場のファイルは1日で消える
  end

  def reject(post)
    post.errors.add(:media, NOT_FOUND_MESSAGE)
    raise ActiveRecord::RecordInvalid, post
  end
end
