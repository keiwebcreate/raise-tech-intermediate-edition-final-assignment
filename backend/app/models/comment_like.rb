# コメントのいいね（like.md 4.4、database-design.md 3.13）。
# Comment に has_many は置かない（コメント1件ずつ数える書き方を防ぐ。数は CommentStats でまとめて読む）
class CommentLike < ApplicationRecord
  belongs_to :comment
  belongs_to :user
end
