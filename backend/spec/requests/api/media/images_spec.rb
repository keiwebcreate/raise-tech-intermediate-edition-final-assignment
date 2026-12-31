require "rails_helper"

RSpec.describe "画像の API：投稿の画像を送る", type: :request, openapi: { tags: [ "Api::Media" ] } do
  include ServerLimitsHelpers
  let(:user) { create(:user) }

  def send_file(file)
    post "/api/media/images", params: { file: file }
  end

  def expect_file_error(message)
    expect(response).to have_http_status(:unprocessable_content)
    expect(response.parsed_body["errors"]).to eq([ { "field" => "file", "message" => message } ])
    expect(MediaStorage.client.api_requests).to be_empty
  end

  # 1コマ目が赤、2コマ目が青の、動く GIF
  def animated_gif
    red, blue = [ [ 255, 0, 0 ], [ 0, 0, 255 ] ].map do |color|
      Vips::Image.black(40, 20, bands: 3).add(color).cast(:uchar).copy(interpretation: :srgb)
    end
    Vips::Image.arrayjoin([ red, blue ], across: 1)
               .mutate { |image| image.set_type!(GObject::GINT_TYPE, "page-height", 20) }
               .write_to_buffer(".gif")
  end

  it "ログインしていなければ 401" do
    send_file(image_upload)

    expect(response).to have_http_status(:unauthorized)
    expect(MediaStorage.client.api_requests).to be_empty
  end

  context "ログインしている" do
    before { sign_in(user) }

    it "画像の処理が混雑すると429 MEDIA_BUSYで、S3へ置かない（#138）" do
      stub_const("HeavyMedia::WAIT_SECONDS", 0.05)
      file = image_upload(width: 20, height: 20)
      MediaStorage.client
      with_media_lock do
        send_file(file)
        aggregate_failures do
          expect(response).to have_http_status(:too_many_requests)
          expect(response.parsed_body).to eq("code" => "MEDIA_BUSY",
            "message" => "ただいま混み合っています。少し待ってから、もう一度お試しください", "errors" => [])
          expect(MediaStorage.client.api_requests).to be_empty
        end
      end
    end

    it "自分の一時置き場に、横 1600px の WebP で置き、キーと期限付き URL を 201 で返す" do
      send_file(image_upload(width: 3200, height: 1800))

      expect(response).to have_http_status(:created)
      body = response.parsed_body
      expect(body.keys).to contain_exactly("key", "url")
      expect(body["key"]).to match(%r{\Atmp/#{user.id}/[0-9a-f]{32}\.webp\z})
      expect(body["url"]).to include(body["key"], "X-Amz-Expires=3600")
      put = MediaStorage.client.api_requests.last
      expect(put[:params]).to include(key: body["key"], content_type: "image/webp")
      expect([ saved_image.width, saved_image.height ]).to eq([ 1600, 900 ])
    end

    it "縦長の画像も、横を 1600px にする", openapi: false do
      send_file(image_upload(width: 3000, height: 4000))

      expect([ saved_image.width, saved_image.height ]).to eq([ 1600, 2133 ])
    end

    # WebP は1辺 16,383px まで
    it "とても縦長の画像は、縦 16,383px まで縮める", openapi: false do
      send_file(upload(picture(width: 1000, height: 20_000).write_to_buffer(".png"), "long.png", "image/png"))

      expect(response).to have_http_status(:created)
      expect(saved_image.height).to eq(16_383)
      expect(saved_image.width).to be_within(1).of(819)
    end

    it "小さい画像は大きくしない", openapi: false do
      send_file(image_upload(width: 200, height: 300))

      expect([ saved_image.width, saved_image.height ]).to eq([ 200, 300 ])
    end

    # 1つの例で何度も送ると、ログインの確認の SQL を Prosopite が N+1 と数えるので、形式ごとに分ける
    [ ".png", ".webp", ".gif" ].each do |format|
      it "#{format} の画像も受ける", openapi: false do
        send_file(image_upload(format: format))

        expect(response).to have_http_status(:created)
      end
    end

    it "動く GIF は、1コマ目だけを残す", openapi: false do
      gif = animated_gif
      expect(Vips::Image.new_from_buffer(gif, "").get("n-pages")).to eq(2) # 本当に2コマある

      send_file(upload(gif, "move.gif", "image/gif"))

      expect([ saved_image.width, saved_image.height ]).to eq([ 40, 20 ])
      expect(saved_image.get_fields).not_to include("n-pages")
      red, green, blue = saved_image.getpoint(20, 10)
      expect([ red, green, blue ]).to match([ be > 200, be < 60, be < 60 ])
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

    it "名前だけ .jpg の文字のファイルは 422" do
      send_file(upload("これは画像ではありません", "photo.jpg"))

      expect_file_error("JPEG・PNG・WebP・GIF の画像を選んでください")
    end

    it "SVG は 422", openapi: false do
      svg = %(<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>)

      send_file(upload(svg, "a.svg", "image/svg+xml"))

      expect_file_error("JPEG・PNG・WebP・GIF の画像を選んでください")
    end

    [ ".jpg", ".png", ".gif" ].each do |format|
      it "途中で切れた #{format} の画像は 422", openapi: false do
        data = Vips::Image.gaussnoise(300, 300).cast(:uchar).write_to_buffer(format)

        send_file(upload(data.byteslice(0, data.bytesize / 2), "photo#{format}"))

        expect_file_error("JPEG・PNG・WebP・GIF の画像を選んでください")
      end
    end

    it "5MB を超えるファイルは 422", openapi: false do
      data = picture(width: 10, height: 10).write_to_buffer(".jpg")

      send_file(upload(data + ("\0" * 5.megabytes), "photo.jpg"))

      expect_file_error("画像は1枚5MBまでです")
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
      post "/api/media/images"
      expect_file_error("JPEG・PNG・WebP・GIF の画像を選んでください")

      post "/api/media/images", params: { file: "photo.jpg" }
      expect_file_error("JPEG・PNG・WebP・GIF の画像を選んでください")
    end
  end
end
