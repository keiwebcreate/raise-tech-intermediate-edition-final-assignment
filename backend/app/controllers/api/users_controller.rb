module Api
  # プロフィール・本棚の一覧（book.md 8.3）・フォローの一覧（profile.md 7章）
  class UsersController < ApplicationController
    include UserLookup

    def show
      user = target_user
      profile = UserProfile.call(user: user, viewer: current_user)
      render json: UserProfileResource.new(user, params: profile).serialize
    end

    def bookshelf
      items, next_cursor = UserBookshelf.call(username: params[:username], status: params[:status],
                                              cursor: params[:cursor], viewer: current_user)
      render json: { items: BookshelfEntryResource.new(items).to_h, nextCursor: next_cursor }
    end

    def following
      render_follow_list(:following)
    end

    def followers
      render_follow_list(:followers)
    end

    private

    # 400（目印の形）→ 404（人）の順に確かめる
    def render_follow_list(list)
      position = PageCursor.decode(params[:cursor], i: :id)
      users, next_cursor = FollowList.call(owner: target_user, list: list, position: position)
      status = FollowStatus.for(viewer: current_user, user_ids: users.map(&:id))
      items = UserListItemResource.new(users, params: { viewer: current_user, follow_status: status }).to_h
      render json: { items: items, nextCursor: next_cursor }
    end
  end
end
