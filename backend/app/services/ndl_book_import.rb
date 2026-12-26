# NDL の検索の結果から本を取り込む（detailed-design.md 7.2）。画面から本の情報は受け取らない
class NdlBookImport
  # [ 本, 新しく作ったか ] を返す
  def self.call(ndl_id)
    unless ndl_id.is_a?(String) && ndl_id.present?
      raise ApiError.validation(field: "ndlId", message: "本を選び直してください")
    end

    # もう取り込んであれば、キャッシュが切れていても、そのまま返す
    existing = Book.find_by(ndl_id: ndl_id)
    return [ existing, false ] if existing

    item = BookSearch.cached_item(ndl_id) or raise ApiError.book_candidate_expired
    BookImporter.call(item.slice(:ndl_id, :title, :authors, :publisher, :published_year)
                          .merge(source: "ndl", isbn: item[:isbn13]))
  end
end
