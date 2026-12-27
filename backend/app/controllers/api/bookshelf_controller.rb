module Api
  # 本棚の保存と削除（book.md 8.3）。どちらも自分の記録だけ
  class BookshelfController < ApplicationController
    wrap_parameters false

    def update
      # 本がなければ、入力を確かめる前に 404
      book = Book.find_by(id: params[:book_id]) or raise ApiError.book_not_found
      attributes = params.permit(:status, :rating, :review, :is_public, :cover_key).to_h.symbolize_keys
      entry = BookshelfRecorder.call(user: current_user, book: book, attributes: attributes)
      entry.book = book
      render json: BookshelfEntryResource.new(entry).serialize
    end

    def destroy
      BookshelfRemover.call(user: current_user, book_id: params[:book_id])
      head :no_content
    end
  end
end
