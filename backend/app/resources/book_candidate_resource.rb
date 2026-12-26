# BookCandidate（NDL の検索の結果。detailed-design.md 3.2）
class BookCandidateResource
  include Alba::Resource

  transform_keys :lower_camel
  attributes :ndl_id, :isbn13, :title, :authors, :publisher, :published_year, :book_id, :my_status
end
