# 本のページの「イベント」タブ（book.md 5.7）。この本が課題本の、見てよいイベント投稿を20件ずつ
class BookEvents
  # [ 投稿の並び, nextCursor ] を返す
  def self.call(user:, book:, cursor:)
    EventPage.sections(Post.visible_to(user).where(book_id: book.id), cursor: cursor)
  end
end
