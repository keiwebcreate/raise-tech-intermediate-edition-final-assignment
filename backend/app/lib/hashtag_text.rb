# ハッシュタグの決まり（hashtag.md 3章）。画面の features/hashtags/hashtagText.ts と同じ決まりにする。
# 片方を直したら、もう片方も直す（spec/fixtures/hashtag_cases.json を両方のテストが読む）
module HashtagText
  MAX_LENGTH = 30
  # そろえる前の言葉の上限。NFKC は、結合する記号が長く続くと時間がかかるので、長すぎる言葉はそろえない
  MAX_INPUT_LENGTH = 280
  WORD = '\p{L}\p{M}\p{N}_＿'
  # 絵文字の形を決める印。分類は「結合する記号」だが、この後ろの # は拾う（❤️ や 1️⃣ のすぐあと）
  EMOJI_MARKS = '\u{FE0E}\u{FE0F}\u{20E3}'
  # URL は先に読み飛ばす。# は、使える文字のすぐあとなら拾わない
  PATTERN = /https?:\/\/[\x21-\x7E]+|(?:(?<![#{WORD}])|(?<=[#{EMOJI_MARKS}]))[#＃]([#{WORD}]+)/
  # そろえた形で確かめる（NFKC で記号や空白に変わる文字があるため）。文字が1つは要る
  NAME = /\A(?!\p{M})(?=.*\p{L})[\p{L}\p{M}\p{N}_]{1,#{MAX_LENGTH}}\z/

  # 本文から、そろえた名前を重なりなしで
  def self.names(text)
    text.to_s.scan(PATTERN).filter_map { |(word)| name(word) if word }.uniq
  end

  # 検索の言葉・URL の言葉をそろえる
  def self.query(text)
    return "" if text.to_s.length > MAX_INPUT_LENGTH

    User.trim(normalize(text).sub(/\A[#[:space:]]+/, ""))
  end

  # 2回通す：1回だと、そろえた形をもう一度そろえると変わる文字がある（J̌ など）
  def self.normalize(text)
    TextNormalizer.call(TextNormalizer.call(text))
  end

  def self.name(word)
    found = normalize(word)
    found if NAME.match?(found)
  end
  private_class_method :name
end
