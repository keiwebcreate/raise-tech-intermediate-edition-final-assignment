# ISBN を13けたにそろえる（book.md 4.3）。形だけでなく、最後のけた（チェックディジット）も確かめる
module Isbn
  SHAPE = /\A(?:\d{9}[\dX]|\d{13})\z/

  # 全角を半角にして、ハイフン・空白を取る
  def self.clean(text)
    text.to_s.unicode_normalize(:nfkc).gsub(/[\p{Pd}\u2212\s]/, "").upcase
  end

  # 10けた・13けたの ISBN の形か（番号が正しいかは見ない）。検索の欄の言葉を見分けるのに使う
  def self.shaped?(text)
    SHAPE.match?(clean(text))
  end

  # 正しい番号なら13けたにして返す。そうでなければ nil
  def self.normalize(text)
    digits = clean(text)
    return nil unless SHAPE.match?(digits)

    if digits.length == 13
      digits if digits.start_with?("978", "979") && check_digit13(digits[0, 12]) == digits[12]
    elsif valid10?(digits)
      body = "978#{digits[0, 9]}"
      body + check_digit13(body)
    end
  end

  def self.check_digit13(body)
    sum = body.each_char.with_index.sum { |char, index| char.to_i * (index.even? ? 1 : 3) }
    ((10 - sum % 10) % 10).to_s
  end

  def self.valid10?(digits)
    sum = digits.each_char.with_index.sum { |char, index| (char == "X" ? 10 : char.to_i) * (10 - index) }
    (sum % 11).zero?
  end
  private_class_method :check_digit13, :valid10?
end
