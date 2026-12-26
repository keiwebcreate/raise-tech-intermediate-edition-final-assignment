# 本のページの「感想」の一覧（book.md 5.7）。公開で感想のある記録を、書き直した日の新しい順に20件ずつ
class BookReviews
  # position は { t:, i: }（続きの目印の中身）か nil。[ 記録の並び, nextCursor ] を返す
  def self.call(book:, position:)
    table = BookshelfEntry.arel_table
    scope = BookshelfEntry.where(book_id: book.id, is_public: true).where.not(review: nil)
    if position
      scope = scope.where(table[:updated_at].lt(position[:t])
                                            .or(table[:updated_at].eq(position[:t]).and(table[:id].lt(position[:i]))))
    end
    rows = scope.includes(:user).order(updated_at: :desc, id: :desc).limit(PageCursor::FETCH_SIZE).to_a

    PageCursor.paginate(rows) { |last| { t: last.updated_at, i: last.id } }
  end
end
