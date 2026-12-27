module Api
  # 画像を送る（post.md 7.1）。返すのは一時置き場のキーと期限付き URL
  class MediaController < ApplicationController
    wrap_parameters false

    def images
      render json: PostImage.upload(user: current_user, file: params[:file]), status: :created
    end

    def icons
      render json: IconImage.upload(user: current_user, file: params[:file]), status: :created
    end

    def covers
      render json: CoverImage.upload(user: current_user, file: params[:file]), status: :created
    end
  end
end
