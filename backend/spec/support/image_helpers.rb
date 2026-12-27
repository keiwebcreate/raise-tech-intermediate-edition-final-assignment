# 表紙のテストで使う画像。ファイルを置かず、libvips でその場で作る
module ImageHelpers
  def picture(width:, height:)
    Vips::Image.black(width, height, bands: 3).add([ 200, 100, 50 ]).cast(:uchar)
  end

  def upload(data, filename, content_type = "image/jpeg")
    Rack::Test::UploadedFile.new(StringIO.new(data), content_type, true, original_filename: filename)
  end

  def image_upload(width: 800, height: 400, format: ".jpg")
    upload(picture(width: width, height: height).write_to_buffer(format), "photo#{format}")
  end

  # S3 に送った中身を、画像として読み直す
  def saved_image
    put = MediaStorage.client.api_requests.find { |request| request[:operation_name] == :put_object }
    Vips::Image.new_from_buffer(put[:params][:body], "")
  end
end

RSpec.configure do |config|
  config.include ImageHelpers
end
