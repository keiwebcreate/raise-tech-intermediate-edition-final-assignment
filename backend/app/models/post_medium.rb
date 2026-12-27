# 投稿の画像・動画の1件（post.md 3章、database-design.md 3.7）。動画は、動画を作るときに使う
class PostMedium < ApplicationRecord
  TYPES = %w[image video].freeze

  belongs_to :post

  enum :media_type, TYPES.index_with(&:itself), scopes: false, instance_methods: false
end
