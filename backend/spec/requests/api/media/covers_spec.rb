require "rails_helper"

RSpec.describe "画像の API：表紙を送る", type: :request, openapi: { tags: [ "Api::Media" ] } do
  let(:user) { create(:user) }

  def send_file(file)
    post "/api/media/covers", params: { file: file }
  end

  def expect_file_error(message)
    expect(response).to have_http_status(:unprocessable_content)
    expect(response.parsed_body["errors"]).to eq([ { "field" => "file", "message" => message } ])
    expect(MediaStorage.client.api_requests).to be_empty
  end

  it "ログインしていなければ 401" do
    send_file(image_upload)

    expect(response).to have_http_status(:unauthorized)
    expect(MediaStorage.client.api_requests).to be_empty
  end

  context "ログインしている" do
    before { sign_in(user) }

    it "自分の一時置き場に WebP で置き、キーと期限付き URL を 201 で返す" do
      send_file(image_upload(width: 1200, height: 900))

      expect(response).to have_http_status(:created)
      body = response.parsed_body
      expect(body.keys).to contain_exactly("key", "url")
      expect(body["key"]).to match(%r{\Atmp/#{user.id}/[0-9a-f]{32}\.webp\z})
      expect(body["url"]).to include(body["key"], "X-Amz-Expires=3600")
      put = MediaStorage.client.api_requests.last
      expect(put[:params]).to include(key: body["key"], content_type: "image/webp")
      expect([ saved_image.width, saved_image.height ]).to eq([ 600, 450 ])
    end

    it "PNG と WebP も受ける", openapi: false do
      [ ".png", ".webp" ].each do |format|
        send_file(image_upload(format: format))

        expect(response).to have_http_status(:created)
      end
    end

    it "小さい画像は大きくしない", openapi: false do
      send_file(image_upload(width: 200, height: 300))

      expect([ saved_image.width, saved_image.height ]).to eq([ 200, 300 ])
    end

    it "向きを直して、位置情報などを消す", openapi: false do
      photo = picture(width: 400, height: 200).mutate do |image|
        image.set_type!(GObject::GSTR_TYPE, "exif-ifd3-GPSLatitude", "35/1 40/1 0/1")
        image.set_type!(GObject::GINT_TYPE, "orientation", 6) # 90度 回して見る印
      end.write_to_buffer(".jpg")
      expect(Vips::Image.new_from_buffer(photo, "").get_fields).to include("exif-ifd3-GPSLatitude")

      send_file(upload(photo, "photo.jpg"))

      expect([ saved_image.width, saved_image.height ]).to eq([ 200, 400 ])
      expect(saved_image.get_fields.grep(/\A(exif|xmp|iptc)/)).to be_empty
    end

    # iPhone の写真は、色の範囲が広い Display P3 のことが多い。色の情報は消すので、先に sRGB へ直す
    it "Display P3 の写真も、色がずれない", openapi: false do
      photo = picture(width: 400, height: 400).copy(interpretation: :srgb)
                                              .icc_transform("p3", input_profile: "srgb")
      expect(photo.getpoint(200, 200).map(&:round)).not_to eq([ 200, 100, 50 ]) # P3 では値が変わっている

      send_file(upload(photo.write_to_buffer(".jpg"), "photo.jpg"))

      saved_image.getpoint(200, 200).zip([ 200, 100, 50 ]).each do |actual, expected|
        expect(actual).to be_within(6).of(expected)
      end
    end

    it "名前だけ .jpg の文字のファイルは 422" do
      send_file(upload("これは画像ではありません", "photo.jpg"))

      expect_file_error("JPEG・PNG・WebP の画像を選んでください")
    end

    it "SVG と GIF は 422", openapi: false do
      svg = %(<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>)
      [ upload(svg, "a.svg", "image/svg+xml"), upload(picture(width: 10, height: 10).write_to_buffer(".gif"), "a.gif") ]
        .each do |file|
          send_file(file)

          expect_file_error("JPEG・PNG・WebP の画像を選んでください")
        end
    end

    it "途中で切れた画像は 422", openapi: false do
      data = picture(width: 600, height: 600).write_to_buffer(".jpg")

      send_file(upload(data.byteslice(0, data.bytesize / 2), "photo.jpg"))

      expect_file_error("JPEG・PNG・WebP の画像を選んでください")
    end

    it "5MB を超えるファイルは 422", openapi: false do
      data = picture(width: 10, height: 10).write_to_buffer(".jpg")

      send_file(upload(data + ("\0" * 5.megabytes), "photo.jpg"))

      expect_file_error("画像は5MBまでです")
    end

    it "6,000万画素を超える画像は 422", openapi: false do
      send_file(upload(Vips::Image.black(8000, 7501).write_to_buffer(".png"), "big.png", "image/png"))

      expect_file_error("画像の縦横が大きすぎます")
    end

    it "1辺が 65,535 を超える画像は 422", openapi: false do
      send_file(upload(Vips::Image.black(65_536, 3).write_to_buffer(".png"), "long.png", "image/png"))

      expect_file_error("画像の縦横が大きすぎます")
    end

    it "ファイルがない・文字が送られたら 422", openapi: false do
      post "/api/media/covers"
      expect_file_error("JPEG・PNG・WebP の画像を選んでください")

      post "/api/media/covers", params: { file: "photo.jpg" }
      expect_file_error("JPEG・PNG・WebP の画像を選んでください")
    end
  end
end
