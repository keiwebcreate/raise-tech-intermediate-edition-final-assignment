# 記事の本文（ブロックの並び）の決まり（article.md 3章・4.2）。DB も S3 も触らない
module ArticleBlocks
  MAX_BLOCKS = 100
  MAX_IMAGES = 10
  MAX_ITEMS = 30
  MAX_CHARS = 10_000
  HEADING_MAX = 100
  CAPTION_MAX = 100
  EXCERPT_LENGTH = 100
  INVALID_MESSAGE = "記事の内容が正しくありません"
  MISSING_IMAGE_MESSAGE = "画像・動画が見つかりません。選び直してください"

  # 種類ごとの、使ってよいキー
  KEYS = {
    "heading" => %w[type text],
    "paragraph" => %w[type text],
    "quote" => %w[type text],
    "list" => %w[type items],
    "image" => %w[type imageKey caption]
  }.freeze

  # blocks は整えた並び（空は除いたあと）、numbers は同じ順の「送られたときの番号」（0から）、
  # errors は { "blocks" => 文言, "blocks.3" => 文言 }
  Result = Data.define(:blocks, :numbers, :errors)

  def self.read(value)
    value = [] if value.nil?
    return Result.new(blocks: [], numbers: [], errors: { "blocks" => INVALID_MESSAGE }) unless value.is_a?(Array)
    if value.size > MAX_BLOCKS
      return Result.new(blocks: [], numbers: [], errors: { "blocks" => "ブロックは100個までです" })
    end

    blocks = []
    numbers = []
    errors = {}
    images = 0
    value.each_with_index do |raw, number|
      # 画像の数は、空を取り除く前の、送られた数で数える
      images += 1 if raw.is_a?(Hash) && normalize_keys(raw)["type"] == "image"
      block, message = read_block(raw)
      errors["blocks.#{number}"] = message if message
      next unless block

      blocks << block
      numbers << number
    end

    if images > MAX_IMAGES
      errors["blocks"] = "記事の中の画像は10枚までです"
    elsif char_count(blocks) > MAX_CHARS
      errors["blocks"] = "本文は10,000文字以内で入力してください"
    end
    Result.new(blocks: blocks, numbers: numbers, errors: errors)
  end

  def self.char_count(blocks)
    blocks.sum do |block|
      texts(block, caption: true).sum(&:length)
    end
  end

  # 見出し・段落・引用・項目を順に空白でつなぐ。画像の説明は入れない
  def self.excerpt(blocks)
    text = blocks.flat_map { |block| texts(block) }.join(" ").gsub(/[\r\n]+/, " ")
    text.length > EXCERPT_LENGTH ? "#{text[0, EXCERPT_LENGTH]}…" : text
  end

  # 空白なしでつなぐと、隣の文字とくっついて別の言葉になるので、改行でつなぐ
  def self.hashtag_text(blocks)
    blocks.reject { |block| block["type"] == "heading" }.flat_map { |block| texts(block) }.join("\n")
  end

  def self.image_keys(blocks)
    blocks.filter_map { |block| block["imageKey"] if block["type"] == "image" }
  end

  # map は { 今のキー => 置き換えるキー }。元の並びは変えない
  def self.replace_keys(blocks, map)
    blocks.map do |block|
      block["type"] == "image" ? block.merge("imageKey" => map.fetch(block["imageKey"])) : block
    end
  end

  def self.texts(block, caption: false)
    case block["type"]
    when "list" then block["items"]
    when "image" then caption ? [ block["caption"] ] : []
    else [ block["text"] ]
    end
  end
  private_class_method :texts

  # 受け取った params は snake_case にそろっているので、imageKey に戻してから見る
  def self.normalize_keys(raw)
    raw.to_h { |key, item| [ key.to_s.camelize(:lower), item ] }
  end
  private_class_method :normalize_keys

  # [ 整えたブロック, 文言 ]。誤りがあればブロックは nil、空のブロックは両方 nil
  def self.read_block(raw)
    return [ nil, INVALID_MESSAGE ] unless raw.is_a?(Hash)

    block = normalize_keys(raw)
    type = block["type"]
    return [ nil, INVALID_MESSAGE ] unless KEYS.key?(type) && (block.keys - KEYS.fetch(type)).empty?

    case type
    when "list" then read_list(block)
    when "image" then read_image(block)
    else read_text(block)
    end
  end
  private_class_method :read_block

  def self.read_text(block)
    text = block["text"]
    return [ nil, INVALID_MESSAGE ] unless text.nil? || text.is_a?(String)

    text = User.trim(text.to_s)
    if block["type"] == "heading"
      text = one_line(text)
      return [ nil, "見出しは100文字以内で入力してください" ] if text.length > HEADING_MAX
    end
    text.empty? ? [ nil, nil ] : [ { "type" => block["type"], "text" => text }, nil ]
  end
  private_class_method :read_text

  def self.read_list(block)
    items = block["items"] || []
    return [ nil, INVALID_MESSAGE ] unless items.is_a?(Array) && items.all?(String)
    return [ nil, "箇条書きの項目は30個までです" ] if items.size > MAX_ITEMS

    items = items.map { |item| one_line(User.trim(item)) }.reject(&:empty?)
    items.empty? ? [ nil, nil ] : [ { "type" => "list", "items" => items }, nil ]
  end
  private_class_method :read_list

  def self.read_image(block)
    key = block["imageKey"]
    caption = block["caption"]
    return [ nil, INVALID_MESSAGE ] unless caption.nil? || caption.is_a?(String)

    caption = User.trim(caption.to_s)
    return [ nil, "画像の説明は100文字以内で入力してください" ] if caption.length > CAPTION_MAX
    return [ nil, nil ] if key.nil? && caption.empty?
    return [ nil, MISSING_IMAGE_MESSAGE ] unless key.is_a?(String)

    [ { "type" => "image", "imageKey" => key, "caption" => caption }, nil ]
  end
  private_class_method :read_image

  # 1行の欄の改行は、空白1つにする
  def self.one_line(text)
    text.gsub(/[\r\n]+/, " ")
  end
  private_class_method :one_line
end
