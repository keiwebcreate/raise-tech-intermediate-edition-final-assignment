# 本のページに出す数字と、自分の記録（book.md 5.7）。星の平均・人数は公開の記録だけで数える（本人が見ても同じ）
class BookPage
  Result = Data.define(:rating_average, :rating_count, :status_counts, :my_entry)

  def self.call(book:, user:)
    public_entries = BookshelfEntry.where(book_id: book.id, is_public: true)
    count, average = public_entries.where.not(rating: nil).pick(Arel.sql("COUNT(*)"), Arel.sql("AVG(rating)"))
    by_status = public_entries.group(:status).count
    my_entry = BookshelfEntry.find_by(user_id: user.id, book_id: book.id)
    my_entry&.book = book

    Result.new(
      rating_average: average && average.to_d.round(1).to_f,
      rating_count: count,
      status_counts: { read: by_status.fetch("read", 0), reading: by_status.fetch("reading", 0),
                       wantToRead: by_status.fetch("want_to_read", 0) },
      my_entry: my_entry
    )
  end
end
