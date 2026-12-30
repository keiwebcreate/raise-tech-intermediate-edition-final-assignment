# 記事の下書き（article.md、database-design.md 3.11）。本人だけが見るので、どこから読んでも user_id で絞る
class ArticleDraft < ApplicationRecord
  include ArticleBody

  # 1人が持てる下書きの数
  MAX_PER_USER = 20

  belongs_to :user
  belongs_to :group, optional: true
  belongs_to :book, optional: true

  # 一覧の書き出し。下書きはよく変わるので保存せず、そのつど作る
  def excerpt
    ArticleBlocks.excerpt(blocks)
  end
end
