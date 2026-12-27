# 投稿（post.md、database-design.md 3.6）
class Post < ApplicationRecord
  CONTENT_MAX_LENGTH = 280
  TYPES = %w[normal event article].freeze

  belongs_to :user
  belongs_to :book, optional: true

  # normal などの名前がほかの名前とぶつからないように、scope とメソッドは作らない
  enum :post_type, TYPES.index_with(&:itself), scopes: false, instance_methods: false, validate: true

  # 前後の空白と改行を取ってから数える（途中の改行は残る）
  normalizes :content, with: ->(value) { User.trim(value) }

  # 記事（本文なし）は、記事を作るときに別の決まりにする
  validates :content, presence: { message: "本文を入力してください" }
  validates :content, length: { maximum: CONTENT_MAX_LENGTH, message: "280文字以内で入力してください" }

  # 見せる相手（N-25）。投稿を読む所は、必ずここを通す。
  # 今はグループがないので全部。グループを作るときに、承認制のグループの投稿を条件で絞る（detailed-design.md 5.3）
  def self.visible_to(_user)
    all
  end
end
