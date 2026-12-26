# 同じ本は1冊にまとめて登録する（book.md 5.2）。手で入れる本（BK-08）と NDL からの取り込み（BK-02）の両方が使う
class BookImporter
  # attributes は source・ndl_id・isbn・title・authors・publisher・published_year。
  # [ 本, 新しく作ったか ] を返す。入力の誤りは ActiveRecord::RecordInvalid（422 になる）
  def self.call(attributes)
    book = Book.new(attributes)
    existing = find_existing(book)
    return [ existing, false ] if existing

    book.save!
    [ book, true ]
  rescue ActiveRecord::RecordNotUnique
    # 同時に同じ本が登録された（確かめたあとに、ほかの人が保存した）。保存のトランザクションの外で探し直す
    existing = find_existing(book)
    raise unless existing

    [ existing, false ]
  end

  # ISBN → NDL の ID の順に探す
  def self.find_existing(book)
    (book.isbn13 && Book.find_by(isbn13: book.isbn13)) || (book.ndl_id && Book.find_by(ndl_id: book.ndl_id))
  end
  private_class_method :find_existing
end
