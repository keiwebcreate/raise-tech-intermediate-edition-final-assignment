# 本棚から外す（book.md 5.4）。自分の記録だけ。本そのものは消さない。表紙を付けていたら、その画像も消す
class BookshelfRemover
  def self.call(user:, book_id:)
    found = BookshelfEntry.find_by(user_id: user.id, book_id: book_id) or
      raise ApiError.bookshelf_entry_not_found

    BookshelfEntry.transaction do
      # ロックして読み直す（同時の差し替えで、新しい画像が残らないように）
      entry = BookshelfEntry.lock.find_by(id: found.id) or raise ApiError.bookshelf_entry_not_found
      entry.destroy!
      S3ObjectsDeleteJob.schedule([ entry.cover_image_key ]) if entry.cover_image_key
    end
  end
end
