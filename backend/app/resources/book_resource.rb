# Book（detailed-design.md 3.2）。表紙の画像は持たない（画面は題名入りの色カード）
class BookResource
  include Alba::Resource

  transform_keys :lower_camel
  attributes :id, :title, :authors, :publisher, :published_year, :isbn13, :source
end
