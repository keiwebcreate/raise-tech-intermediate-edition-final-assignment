# 本のページの「投稿」の一覧（book.md 5.7）。この本が付いた、見てよい投稿を新しい順に20件ずつ
class BookPosts
  # position は { t:, i: }（続きの目印の中身）か nil。[ 投稿の並び, nextCursor ] を返す
  def self.call(user:, book:, position:)
    scope = Post.visible_to(user).where(book_id: book.id)
    scope = scope.older_than(position) if position
    rows = scope.includes(:user, :book, :media, :event).newest_first.limit(PageCursor::FETCH_SIZE).to_a

    PageCursor.paginate(rows) { |last| { t: last.created_at, i: last.id } }
  end
end
