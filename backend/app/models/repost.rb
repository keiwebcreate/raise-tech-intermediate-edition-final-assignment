# 投稿のリポスト（repost.md、database-design.md 3.15）。
# Post に has_many は置かない（PostLike と同じ。数は PostStats でまとめて読む）
class Repost < ApplicationRecord
  include TimelineOrder

  # タイムラインの目印の種類（k）
  TIMELINE_KIND = 1

  belongs_to :post
  belongs_to :user
end
