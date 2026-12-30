# 記事の画像を正式な場所へ写す（article.md 7章）。投稿の画像の PostMediaChange と同じ形。
# 使い方：ArticleInput で確かめる → copying の中で保存する（保存のロックの中で recheck! を呼ぶ）。
# 写すのはトランザクションの外で呼ぶ（S3 を待つ間、行をロックしない）
class ArticleImages
  # 公開した記事の置き場（下書きは drafts/{利用者 ID}）
  def self.published_directory
    "articles/#{Time.current.strftime('%Y/%m')}"
  end

  # keep は、そのまま使うキー（直す記事・下書きに今付いているもの）
  def initialize(directory:, keep: [])
    @directory = directory
    @keep = keep
  end

  # input の画像のキーのうち keep にないものを写し、{ 送られたキー => 保存するキー } をブロックに渡す。
  # 保存できなかったら、写したファイルは使われないので消す
  def copying(input)
    saved = false
    copied = []
    map = input.key_fields.to_h do |key, field|
      next [ key, key ] if @keep.include?(key)

      [ key, copy(key, field).tap { |new_key| copied << new_key } ]
    end
    result = yield map
    saved = true
    result
  ensure
    S3ObjectsDeleteJob.schedule(copied) if !saved && copied&.any?
  end

  # 送られた項目のそのまま使うキーが、今も current_keys にあるかを確かめる（保存のロックの中で呼ぶ）。
  # 送られていない項目は見ない（別のタブで画像を替えただけで、題名だけの保存が失敗しないように）
  def recheck!(input, current_keys)
    gone = (input.sent_image_keys & @keep) - current_keys
    reject(input.key_fields.fetch(gone.first)) if gone.any?
  end

  private

  # 写す元がなければ、その欄の 422（一時置き場のファイルは1日で消える）。ほかの失敗はそのまま投げて 500 にする
  def copy(key, field)
    TemporaryImage.copy(key, directory: @directory)
  rescue MediaStorage::NotFound
    reject(field)
  end

  def reject(field)
    raise ApiError.validation(field: field, message: ArticleBlocks::MISSING_IMAGE_MESSAGE)
  end
end
