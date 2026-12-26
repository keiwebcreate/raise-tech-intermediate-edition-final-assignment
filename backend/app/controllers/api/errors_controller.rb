module Api
  # /api の中の、どの API にも当てはまらない URL。ログインしていなくても 404 にする（CSRF も確かめない）
  class ErrorsController < ApplicationController
    skip_before_action :authenticate!
    skip_forgery_protection

    def not_found
      raise ApiError.not_found
    end
  end
end
