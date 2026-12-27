module Api
  # フォローする・やめる（profile.md 7.2）
  class FollowsController < ApplicationController
    include UserLookup

    wrap_parameters false

    def update
      target = target_user
      FollowCreator.call(user: current_user, target: target)
      render_follow(target, following: true)
    end

    def destroy
      target = target_user
      FollowRemover.call(user: current_user, target: target)
      render_follow(target, following: false)
    end

    private

    def render_follow(target, following:)
      render json: { following: following, followerCount: Follow.where(following_id: target.id).count }
    end
  end
end
