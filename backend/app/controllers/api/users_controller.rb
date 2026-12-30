module Api
  # ユーザー検索（user-search.md 7章）・プロフィール（見る・直す・投稿・記事）・本棚の一覧（book.md 8.3）・フォローの一覧（profile.md 7章）
  class UsersController < ApplicationController
    include UserLookup
    include PostRendering
    include SentAttributes

    wrap_parameters false

    def index
      users, next_cursor = UserSearch.call(query: params[:q], cursor: params[:cursor])
      render_user_list(users, next_cursor)
    end

    def show
      render_profile(target_user, viewer: current_user)
    end

    def update
      user = ProfileUpdater.call(user: current_user, attributes: sent_attributes(:display_name, :bio, :icon_key))
      render_profile(user, viewer: user)
    end

    # 400（目印の形）→ 404（人）の順に確かめる
    def posts
      position = PageCursor.decode(params[:cursor], t: :time, k: :kind, i: :id)
      entries, next_cursor = TimelineQuery.by_author(viewer: current_user, author: target_user, position: position)
      items = TimelineItemResource.new(entries, params: post_resource_params(entries.map(&:post))).to_h
      render json: { items: items, nextCursor: next_cursor }
    end

    # 400（目印の形）→ 404（人）の順に確かめる
    def articles
      position = PageCursor.decode(params[:cursor], t: :time, i: :id)
      posts, next_cursor = UserArticles.call(viewer: current_user, author: target_user, position: position)
      render json: { items: PostResource.new(posts, params: post_resource_params(posts)).to_h, nextCursor: next_cursor }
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

    def render_profile(user, viewer:)
      profile = UserProfile.call(user: user, viewer: viewer)
      render json: UserProfileResource.new(user, params: profile).serialize
    end

    # 400（目印の形）→ 404（人）の順に確かめる
    def render_follow_list(list)
      position = PageCursor.decode(params[:cursor], i: :id)
      users, next_cursor = FollowList.call(owner: target_user, list: list, position: position)
      render_user_list(users, next_cursor)
    end

    def render_user_list(users, next_cursor)
      status = FollowStatus.for(viewer: current_user, user_ids: users.map(&:id))
      items = UserListItemResource.new(users, params: { viewer: current_user, follow_status: status }).to_h
      render json: { items: items, nextCursor: next_cursor }
    end
  end
end
