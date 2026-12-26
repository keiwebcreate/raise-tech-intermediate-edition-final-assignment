# 本棚の記録（book.md 4.2・5.6、database-design.md 3.5）。1人・1冊につき1件
class BookshelfEntry < ApplicationRecord
  REVIEW_MAX_LENGTH = 1000
  RATINGS = 1..5
  STATUSES = %w[want_to_read reading read].freeze

  belongs_to :user
  belongs_to :book

  # read という名前がほかの名前とぶつからないように、scope とメソッドは作らない
  enum :status, STATUSES.index_with(&:itself),
       scopes: false, instance_methods: false, validate: { message: "状態を選んでください" }

  # 空白だけの感想は「感想なし」にする
  normalizes :review, with: ->(value) { value.presence }

  validates :rating,
            numericality: { only_integer: true, in: RATINGS, message: "星は1〜5で選んでください" },
            allow_nil: true
  validate :rating_only_when_read
  validates :review, length: { maximum: REVIEW_MAX_LENGTH, message: "感想は1000文字以内で入力してください" }
  validates :is_public, inclusion: { in: [ true, false ], message: "公開か自分だけかを選んでください" }

  before_save :set_finished_at

  # 見せる相手（N-25）：公開の記録と、自分の記録。他人の「自分だけ」はどこからも見えない
  def self.visible_to(user)
    where(arel_table[:is_public].eq(true).or(arel_table[:user_id].eq(user.id)))
  end

  private

  def rating_only_when_read
    errors.add(:rating, "星は読了の本だけに付けられます") if rating.present? && status != "read"
  end

  # 読了にした日時。読了になったら今、もう読了ならそのまま、読了でなければ消す
  def set_finished_at
    if status == "read"
      self.finished_at ||= Time.current
    else
      self.finished_at = nil
    end
  end
end
