# 投稿に付いたハッシュタグ（database-design.md 3.19）。行は、投稿を消すと DB の連鎖削除で消える
class PostHashtag < ApplicationRecord
  belongs_to :post
  belongs_to :hashtag
end
