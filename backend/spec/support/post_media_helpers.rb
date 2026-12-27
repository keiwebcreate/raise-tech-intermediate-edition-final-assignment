# 投稿の画像のテストで使う補助
module PostMediaHelpers
  # 画像を送ったあとの、一時置き場のキー
  def tmp_image_key(owner, letter = "a")
    "tmp/#{owner.id}/#{letter * 32}.webp"
  end

  def s3_copies
    MediaStorage.client.api_requests.select { |request| request[:operation_name] == :copy_object }
  end
end

RSpec.configure do |config|
  config.include PostMediaHelpers
end
