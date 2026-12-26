# 使い捨て：仕様書の確認が効くことを確かめるためだけの API（確かめたら消す）
module Api
  class SampleController < ApplicationController
    def show
      render json: { id: rand(1_000_000), createdAt: Time.current.iso8601(3), name: "見本" }
    end
  end
end
