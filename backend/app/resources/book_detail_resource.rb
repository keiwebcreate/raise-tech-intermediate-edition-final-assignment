# BookDetail（本のページ S-09。detailed-design.md 3.2）。params は BookPage の結果
class BookDetailResource < BookResource
  attribute(:rating_average) { params[:page].rating_average }
  attribute(:rating_count) { params[:page].rating_count }
  # キーはここで画面の名前（camelCase）にする（中の Hash は transform_keys されない）
  attribute(:status_counts) { params[:page].status_counts }
  attribute(:my_entry) { params[:page].my_entry && BookshelfEntryResource.new(params[:page].my_entry).to_h }
end
