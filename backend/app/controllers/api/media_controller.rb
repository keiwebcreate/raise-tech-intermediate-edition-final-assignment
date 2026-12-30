module Api
  # 画像・動画を送る（post.md 7.1）。返すのは一時置き場のキーと期限付き URL
  class MediaController < ApplicationController
    wrap_parameters false

    # 動画は大きいので、ここでは受け取らない。画面が S3 へ直接送るための URL を返す
    def videos
      render json: PostVideo.start_upload(user: current_user, size: params[:size]), status: :created
    end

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
