# 本棚に入れる・記録を変える（book.md 5.3・5.8・8章）。M-04 は項目を全部送るので、送られた値でそのまま置き換える
# 表紙（cover_key）だけは、送らなければそのまま・null で外す・一時置き場のキーで付ける（差し替える）
class BookshelfRecorder
  # attributes は status・rating・review・is_public・cover_key。
  # 入力の誤りは ActiveRecord::RecordInvalid か ApiError（どちらも 422 になる）
  def self.call(user:, book:, attributes:)
    new(user, book, attributes).call
  end

  def initialize(user, book, attributes)
    @user = user
    @book = book
    @attributes = attributes
  end

  def call
    entry = BookshelfEntry.find_or_initialize_by(user_id: @user.id, book_id: @book.id)
    tmp_key = requested_cover(entry)
    assign(entry)
    entry.validate! # ★ファイルを写す前に、ほかの項目を確かめる

    cover = tmp_key.is_a?(String) ? copy(tmp_key) : tmp_key
    save_with_cover(entry, cover)
  end

  private

  # 送られた cover_key から、することを決める。:keep（そのまま）・nil（外す）・一時置き場のキー（付ける）
  def requested_cover(entry)
    return :keep unless @attributes.key?(:cover_key)

    key = @attributes[:cover_key]
    return nil if key.nil?
    return :keep if key == entry.cover_image_key
    # ★全体が「自分の一時置き場のキー」の形のときだけ受ける（他人の画像や、ほかの場所を指させない）
    return key if key.is_a?(String) && key.match?(%r{\Atmp/#{@user.id}/[0-9a-f]{32}\.webp\z})

    reject_cover
  end

  # 一時置き場から正式な場所へ写して、新しいキーを返す
  def copy(tmp_key)
    "covers/#{SecureRandom.hex(16)}.webp".tap { |key| MediaStorage.copy(from: tmp_key, to: key) }
  rescue MediaStorage::NotFound
    reject_cover # 一時置き場のファイルは1日で消える
  end

  # 保存する。保存できなかったら、写したファイルは使われないので消す
  def save_with_cover(entry, cover)
    saved = false
    result = save_or_retry(entry, cover)
    saved = true
    result
  ensure
    S3ObjectsDeleteJob.schedule([ cover ]) if !saved && cover.is_a?(String)
  end

  def save_or_retry(entry, cover)
    save(entry, cover)
  rescue ActiveRecord::RecordNotUnique
    # 同時に同じ本が入れられた。保存のトランザクションの外で、できた記録を探して変える（1回だけ）
    save(BookshelfEntry.find_by!(user_id: @user.id, book_id: @book.id), cover)
  end

  def save(found, cover)
    entry = found
    old_key = nil
    BookshelfEntry.transaction do
      # もうある記録は、行をロックして読み直す（同時の差し替えで、前のファイルが残らないように）。
      # まだない行はロックしない（同時に作るとデッドロックになる。一意制約に任せる）
      entry = BookshelfEntry.lock.find(found.id) if found.persisted?
      old_key = entry.cover_image_key
      assign(entry)
      entry.cover_image_key = cover unless cover == :keep
      entry.save!
    end
    S3ObjectsDeleteJob.schedule([ old_key ]) if old_key && old_key != entry.cover_image_key
    entry
  end

  def assign(entry)
    # ★AR は "false" のような文字を true にするので、true/false でなければ nil にして断る（勝手に公開にしない）
    is_public = @attributes[:is_public]
    entry.assign_attributes(
      status: @attributes[:status],
      rating: @attributes[:rating],
      review: @attributes[:review],
      is_public: ([ true, false ].include?(is_public) ? is_public : nil)
    )
  end

  def reject_cover
    raise ApiError.validation(field: "coverKey", message: "画像・動画が見つかりません。選び直してください")
  end
end
