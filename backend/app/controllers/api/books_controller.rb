module Api
  # 本の API（book.md 8.1・8.2）。判断はモデルとサービスに書き、ここは受け渡しだけにする
  class BooksController < ApplicationController
    include PostRendering

    wrap_parameters false

    def search
      result = BookSearch.call(query: params[:q], cursor: params[:cursor], user: current_user)
      render json: { items: BookCandidateResource.new(result.items).to_h, nextCursor: result.next_cursor }
    end

    def import
      render_book(*NdlBookImport.call(params[:ndl_id]))
    end

    def create
      attributes = params.permit(:title, :authors, :publisher, :published_year, :isbn).to_h.symbolize_keys
      render_book(*BookImporter.call(attributes.merge(source: "manual")))
    end

    def show
      book = find_book
      page = BookPage.call(book: book, user: current_user)
      render json: BookDetailResource.new(book, params: { page: page }).serialize
    end

    def reviews
      # 読めない目印は、本があるかより先に 400（detailed-design.md 2.5）
      position = PageCursor.decode(params[:cursor], t: :time, i: :id)
      items, next_cursor = BookReviews.call(book: find_book, position: position)
      render json: { items: ReviewResource.new(items).to_h, nextCursor: next_cursor }
    end

    def posts
      position = PageCursor.decode(params[:cursor], t: :time, i: :id)
      items, next_cursor = BookPosts.call(user: current_user, book: find_book, position: position)
      render json: { items: PostResource.new(items, params: post_resource_params(items)).to_h,
                     nextCursor: next_cursor }
    end

    def events
      # 読めない目印は、本があるかより先に 400（detailed-design.md 2.5）
      EventPage.read_cursor(params[:cursor])
      items, next_cursor = BookEvents.call(user: current_user, book: find_book, cursor: params[:cursor])
      render json: { items: PostResource.new(items, params: post_resource_params(items)).to_h,
                     nextCursor: next_cursor }
    end

    private

    def find_book
      Book.find_by(id: params[:id]) or raise ApiError.book_not_found
    end

    # 新しく作ったら 201、もうあった本は 200
    def render_book(book, created)
      render json: BookResource.new(book).serialize, status: created ? :created : :ok
    end
  end
end
