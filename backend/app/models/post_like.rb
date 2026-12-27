# 投稿のいいね（like.md、database-design.md 3.14）。
# Post に has_many は置かない（投稿1件ずつ数える書き方を防ぐ。数は PostStats でまとめて読む）
class PostLike < ApplicationRecord
  belongs_to :post
  belongs_to :user
end
