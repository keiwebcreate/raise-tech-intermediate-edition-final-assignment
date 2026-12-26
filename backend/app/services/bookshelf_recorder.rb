# 本棚に入れる・記録を変える（book.md 5.3・8章）。M-04 は項目を全部送るので、送られた値でそのまま置き換える
class BookshelfRecorder
  # attributes は status・rating・review・is_public。入力の誤りは ActiveRecord::RecordInvalid（422 になる）
  def self.call(user:, book:, attributes:)
    entry = BookshelfEntry.find_or_initialize_by(user_id: user.id, book_id: book.id)
    save(entry, attributes)
  rescue ActiveRecord::RecordNotUnique
    # 同時に同じ本が入れられた。保存のトランザクションの外で、できた記録を探して変える（1回だけ）
    save(BookshelfEntry.find_by!(user_id: user.id, book_id: book.id), attributes)
  end

  def self.save(entry, attributes)
    # ★AR は "false" のような文字を true にするので、true/false でなければ nil にして断る（勝手に公開にしない）
    is_public = attributes[:is_public]
    entry.assign_attributes(
      status: attributes[:status],
      rating: attributes[:rating],
      review: attributes[:review],
      is_public: ([ true, false ].include?(is_public) ? is_public : nil)
    )
    entry.save!
    entry
  end
  private_class_method :save
end
