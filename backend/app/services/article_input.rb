# 記事の題名・見出し画像・ブロックをまとめて確かめる（article.md 3章・4.2）。公開・編集・下書きで使う。
# 送られていない項目は current（直す記事・下書き）の値を使って、全部をまとめて確かめる
class ArticleInput
  TITLE_MAX = 100
  TITLE_REQUIRED_MESSAGE = "題名を入力してください"
  # 記事1つに付けられるハッシュタグ（違う名前の数。hashtag.md 3章）
  MAX_HASHTAGS = 100
  TOO_MANY_HASHTAGS_MESSAGE = "ハッシュタグは1つの記事に#{MAX_HASHTAGS}個までです"

  attr_reader :title, :header_image_key, :blocks, :key_fields

  # attributes は title・header_image_key・blocks（送られたものだけ）。
  # required は公開と公開した記事の編集で true、下書きで false。
  # extra_keys は、ほかに使ってよい画像のキー（下書きから公開するときの、その下書きのキー）
  def initialize(user:, attributes:, required:, current: nil, extra_keys: [])
    @user = user
    @attributes = attributes
    @required = required
    @usable_keys = (current&.image_keys || []) + extra_keys

    @title_value = sent?(:title) ? attributes[:title] : current&.title
    @title = clean_title(@title_value)
    @header_image_key = sent?(:header_image_key) ? attributes[:header_image_key] : current&.header_image_key
    @read = ArticleBlocks.read(sent?(:blocks) ? attributes[:blocks] : current&.blocks)
    @blocks = @read.blocks
    @key_fields = {}
  end

  # 誤りがあれば、全部をまとめて 422（順は title → headerImageKey → blocks → blocks.0…）
  def validate!
    errors = {}
    errors["title"] = title_error
    errors.merge!(@read.errors)
    check_keys(errors)
    # ブロックに誤りがあるときは、重ねて言わない
    if @required && errors.keys.none? { |field| field.start_with?("blocks") }
      errors["blocks"] = body_error
    end

    list = errors.compact.sort_by { |field, _| field_order(field) }
                 .map { |field, message| { field: field, message: message } }
    raise ApiError.validation_errors(list) if list.any?
  end

  # 送られた項目の画像のキー（写したあとの確かめ直しで、送られていない項目は見ないため）
  def sent_image_keys
    [
      (@header_image_key if sent?(:header_image_key)),
      *(ArticleBlocks.image_keys(@blocks) if sent?(:blocks))
    ].compact
  end

  # 送られた項目だけを record に入れる（画像のキーは map で置き換える）。保存はしない。
  # map にないキーは KeyError にする（写していない一時置き場のキーが、黙って保存されないように）
  def apply(record, map)
    record.title = @title if sent?(:title)
    record.header_image_key = @header_image_key && map.fetch(@header_image_key) if sent?(:header_image_key)
    record.blocks = ArticleBlocks.replace_keys(@blocks, map) if sent?(:blocks)
  end

  private

  def sent?(name)
    @attributes.key?(name)
  end

  # nil は空。文字でなければ nil（誤り）
  def clean_title(value)
    return "" if value.nil?
    return unless value.is_a?(String)

    User.trim(value.gsub(/[\r\n]+/, " "))
  end

  def title_error
    return TITLE_REQUIRED_MESSAGE if @title.nil?
    return TITLE_REQUIRED_MESSAGE if @required && !VisibleText.any?(@title)

    "題名は100文字以内で入力してください" if @title.length > TITLE_MAX
  end

  # 公開するときの本文の確かめ。ハッシュタグは、記録（HashtagRecorder）と同じ数え方にする
  def body_error
    return "本文を入力してください" if ArticleBlocks.char_count(@blocks).zero?

    TOO_MANY_HASHTAGS_MESSAGE if HashtagText.names(ArticleBlocks.hashtag_text(@blocks)).size > MAX_HASHTAGS
  end

  # 使ってよい画像のキーか。同じキーの2回目からと、使えないキーを誤りにして、使ったキーを key_fields に覚える
  def check_keys(errors)
    keys = [ [ @header_image_key, "headerImageKey" ] ]
    @blocks.zip(@read.numbers).each do |block, number|
      keys << [ block["imageKey"], "blocks.#{number}" ] if block["type"] == "image"
    end

    @key_fields = {}
    keys.each do |key, field|
      next if key.nil?

      if @key_fields.key?(key) || !usable?(key)
        errors[field] ||= ArticleBlocks::MISSING_IMAGE_MESSAGE
      else
        @key_fields[key] = field
      end
    end
  end

  # ★形（drafts/{自分の ID}/… など）では決めない。自分の一時置き場の画像か、今使ってよいキーそのものだけ
  # （別の下書きの画像を指せると、片方を消すともう片方の画像がなくなる）
  def usable?(key)
    TemporaryImage.own_key?(key, user: @user) || @usable_keys.include?(key)
  end

  # ブロックの番号は数の順にする（文字の順だと blocks.10 が blocks.2 より前になる）
  def field_order(field)
    return [ %w[title headerImageKey blocks].index(field), 0 ] unless field.start_with?("blocks.")

    [ 3, field.delete_prefix("blocks.").to_i ]
  end
end
