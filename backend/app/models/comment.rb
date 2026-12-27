# コメントと返信（comment.md、database-design.md 3.12）。parent_comment が返信先、root_comment は返信が並ぶ一番上。
# どちらも nil なら、投稿へのコメント。
# has_many は置かない（コメント1件ずつ数える書き方を防ぐ。数は CommentStats でまとめて読む）
class Comment < ApplicationRecord
  CONTENT_MAX_LENGTH = 280
  # 一覧は古い順に50件ずつ（comment.md 4.2。detailed-design.md 2.6 の例外）
  PAGE_SIZE = 50

  belongs_to :post
  belongs_to :user
  belongs_to :parent_comment, class_name: "Comment", optional: true
  belongs_to :root_comment, class_name: "Comment", optional: true

  # 前後の空白と改行を取ってから数える（途中の改行は残る）。数え方は投稿と同じ
  normalizes :content, with: ->(value) { User.trim(value) }

  validates :content, presence: { message: "コメントを入力してください" }
  validates :content, length: { maximum: CONTENT_MAX_LENGTH, message: "280文字以内で入力してください" }

  # 見せる相手（N-25）。コメントは、付いた投稿を見てよい人だけが見られる
  def self.visible_to(user)
    where(post_id: Post.visible_to(user).select(:id))
  end

  # 一覧の並びは古い順（同じ日時は id の小さい順）。position は { t:, i: }（目印の中身）
  def self.oldest_first
    order(created_at: :asc, id: :asc)
  end

  def self.newer_than(position)
    where(arel_table[:created_at].gt(position[:t])
                                 .or(arel_table[:created_at].eq(position[:t]).and(arel_table[:id].gt(position[:i]))))
  end
end
