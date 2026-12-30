# 公開した記事（article.md、database-design.md 3.10）。投稿者・グループ・本・日時は posts の行が持つ
class Article < ApplicationRecord
  include ArticleBody

  # 読む時間の目安。1分で読む文字数
  CHARS_PER_MINUTE = 500

  belongs_to :post, inverse_of: :article

  # 一覧の記事のカードで blocks を読まないように、書き出しと文字数は保存するときに作る
  before_save :set_summary

  def reading_minutes
    [ char_count.fdiv(CHARS_PER_MINUTE).ceil, 1 ].max
  end

  private

  # blocks を読んでいない行（カード）や、blocks を変えていないときは作り直さない
  def set_summary
    return unless will_save_change_to_blocks?

    self.excerpt = ArticleBlocks.excerpt(blocks)
    self.char_count = ArticleBlocks.char_count(blocks)
  end
end
