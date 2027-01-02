# 本（book.md 4.3、database-design.md 3.4）。NDL サーチから取り込んだ本と手入力の本を全員で共有する
class Book < ApplicationRecord
  TITLE_MAX_LENGTH = 500
  AUTHORS_MAX_LENGTH = 500
  PUBLISHER_MAX_LENGTH = 255
  PUBLISHED_YEAR_MIN = 1000
  SOURCES = %w[ndl manual].freeze

  enum :source, SOURCES.index_with(&:itself), scopes: false, instance_methods: false, validate: true

  # 出版年の上限は来年。日本の利用者の「今年」で数える（サーバーの時刻は UTC）
  def self.max_published_year
    Time.now.in_time_zone("Asia/Tokyo").year + 1
  end

  # 手で入れる ISBN（10けた・13けた）。正しければ13けたにして isbn13 に入れる
  attr_reader :isbn

  # 前後の空白は全角も取る（User.trim と同じ）
  normalizes :title, with: ->(value) { User.trim(value) }
  normalizes :authors, :publisher, with: ->(value) { User.trim(value).presence }

  validates :title, presence: { message: "題名を入力してください" }
  validates :title, length: { maximum: TITLE_MAX_LENGTH, message: "題名は500文字以内で入力してください" }
  validates :authors, length: { maximum: AUTHORS_MAX_LENGTH, message: "著者は500文字以内で入力してください" }
  validates :publisher, length: { maximum: PUBLISHER_MAX_LENGTH, message: "出版社は255文字以内で入力してください" }
  validates :published_year,
            numericality: { only_integer: true, greater_than_or_equal_to: PUBLISHED_YEAR_MIN,
                            less_than_or_equal_to: ->(_) { Book.max_published_year },
                            message: "出版年を正しく入力してください" },
            allow_nil: true
  validate :isbn_must_be_correct

  def isbn=(value)
    @isbn = value
    self.isbn13 = value.present? ? Isbn.normalize(value) : nil
  end

  private

  def isbn_must_be_correct
    errors.add(:isbn, "ISBN を正しく入力してください") if isbn.present? && isbn13.nil?
  end
end
