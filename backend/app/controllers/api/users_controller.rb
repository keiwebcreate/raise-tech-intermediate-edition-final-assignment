module Api
  # プロフィールの基本と、本棚の一覧（book.md 8.3）
  class UsersController < ApplicationController
    def show
      user = User.find_by(username: params[:username]) or raise ApiError.user_not_found
      # 読了の冊数は公開の記録だけで数える（本人が見ても同じ。database-design.md 5.3）
      read_count = BookshelfEntry.where(user_id: user.id, status: "read", is_public: true).count
      render json: UserProfileResource.new(user, params: { viewer: current_user, read_count: read_count }).serialize
    end

    def bookshelf
      items, next_cursor = UserBookshelf.call(username: params[:username], status: params[:status],
                                              cursor: params[:cursor], viewer: current_user)
      render json: { items: BookshelfEntryResource.new(items).to_h, nextCursor: next_cursor }
    end
  end
end
