require "rails_helper"

RSpec.describe "画像の API：アイコンを送る", type: :request, openapi: { tags: [ "Api::Media" ] } do
  let(:user) { create(:user) }

  RED = [ 200, 30, 30 ].freeze
  GREEN = [ 30, 200, 30 ].freeze
  BLUE = [ 30, 30, 200 ].freeze

  def send_file(file)
    post "/api/media/icons", params: { file: file }
  end

  def expect_file_error(message)
    expect(response).to have_http_status(:unprocessable_content)
    expect(response.parsed_body["errors"]).to eq([ { "field" => "file", "message" => message } ])
    expect(MediaStorage.client.api_requests).to be_empty
  end

  def block(color, width, height)
    Vips::Image.black(width, height, bands: 3).add(color).cast(:uchar)
  end

  def expect_color(image, x, y, color)
    image.getpoint(x, y).zip(color).each { |actual, expected| expect(actual).to be_within(12).of(expected) }
  end

  def saved_size
    [ saved_image.width, saved_image.height ]
  end

  it "ログインしていなければ 401" do
    send_file(image_upload)

    expect(response).to have_http_status(:unauthorized)
    expect(MediaStorage.client.api_requests).to be_empty
  end

  context "ログインしている" do
    before { sign_in(user) }

    it "自分の一時置き場に 400×400 の WebP で置き、キーと期限付き URL を 201 で返す" do
      send_file(image_upload(width: 1200, height: 900))

      expect(response).to have_http_status(:created)
      body = response.parsed_body
      expect(body.keys).to contain_exactly("key", "url")
      expect(body["key"]).to match(%r{\Atmp/#{user.id}/[0-9a-f]{32}\.webp\z})
      expect(body["url"]).to include(body["key"], "X-Amz-Expires=3600")
      put = MediaStorage.client.api_requests.last
      expect(put[:params]).to include(key: body["key"], content_type: "image/webp")
      expect(saved_size).to eq([ 400, 400 ])
    end

    {
      "横長" => [ 800, 400 ], "縦長" => [ 400, 800 ], "正方形" => [ 800, 800 ],
      "小さい" => [ 100, 100 ], "小さくて横長" => [ 300, 100 ], "片方だけ 400 より小さい" => [ 2000, 100 ],
      "1×1" => [ 1, 1 ]
    }.each do |name, (width, height)|
      it "#{name}の画像も 400×400 になる", openapi: false do
        send_file(image_upload(width: width, height: height, format: ".png"))

        expect(response).to have_http_status(:created)
        expect(saved_size).to eq([ 400, 400 ])
      end
    end

    # ★切り取る前に広げようとすると、数 KB の画像でメモリーを使い切って Rails が止まる
    [ [ 60_000, 3 ], [ 3, 60_000 ], [ 65_000, 1 ], [ 1, 65_000 ] ].each do |width, height|
      it "とても細長い画像（#{width}×#{height}）も、すぐに 400×400 で返る", openapi: false do
        data = Vips::Image.black(width, height, bands: 3).write_to_buffer(".png")
        started = Process.clock_gettime(Process::CLOCK_MONOTONIC)

        send_file(upload(data, "long.png", "image/png"))

        expect(Process.clock_gettime(Process::CLOCK_MONOTONIC) - started).to be < 5
        expect(response).to have_http_status(:created)
        expect(saved_size).to eq([ 400, 400 ])
      end
    end

    it "横長の画像は、真ん中を切り取る", openapi: false do
      photo = block(RED, 400, 400).join(block(GREEN, 400, 400), :horizontal)
                                  .join(block(BLUE, 400, 400), :horizontal)

      send_file(upload(photo.write_to_buffer(".png"), "photo.png", "image/png"))

      [ [ 5, 200 ], [ 200, 200 ], [ 394, 200 ] ].each { |x, y| expect_color(saved_image, x, y, GREEN) }
    end

    it "小さい横長の画像も、真ん中を切り取ってから広げる", openapi: false do
      photo = block(RED, 100, 100).join(block(GREEN, 100, 100), :horizontal)
                                  .join(block(BLUE, 100, 100), :horizontal)

      send_file(upload(photo.write_to_buffer(".png"), "photo.png", "image/png"))

      [ [ 20, 200 ], [ 200, 200 ], [ 380, 200 ] ].each { |x, y| expect_color(saved_image, x, y, GREEN) }
    end

    it "向きを直してから真ん中を切り、位置情報などを消す", openapi: false do
      # 見たときの形：左が赤・右が青の横長。真ん中は、上が緑・下が赤
      middle = block(GREEN, 400, 200).join(block(RED, 400, 200), :vertical)
      shown = block(RED, 400, 400).join(middle, :horizontal).join(block(BLUE, 400, 400), :horizontal)
      photo = shown.rot270.mutate do |image|
        image.set_type!(GObject::GSTR_TYPE, "exif-ifd3-GPSLatitude", "35/1 40/1 0/1")
        image.set_type!(GObject::GINT_TYPE, "orientation", 6) # 90度 回して見る印
      end.write_to_buffer(".jpg")
      expect(Vips::Image.new_from_buffer(photo, "").get_fields).to include("exif-ifd3-GPSLatitude")

      send_file(upload(photo, "photo.jpg"))

      expect(saved_size).to eq([ 400, 400 ])
      expect_color(saved_image, 200, 100, GREEN)
      expect_color(saved_image, 200, 300, RED)
      expect(saved_image.get_fields.grep(/\A(exif|xmp|iptc)/)).to be_empty
    end

    it "Display P3 の写真も、色がずれない", openapi: false do
      photo = picture(width: 800, height: 600).copy(interpretation: :srgb)
                                              .icc_transform("p3", input_profile: "srgb")
      expect(photo.getpoint(400, 300).map(&:round)).not_to eq([ 200, 100, 50 ]) # P3 では値が変わっている

      send_file(upload(photo.write_to_buffer(".jpg"), "photo.jpg"))

      saved_image.getpoint(200, 200).zip([ 200, 100, 50 ]).each do |actual, expected|
        expect(actual).to be_within(6).of(expected)
      end
    end

    it "PNG と WebP も受ける", openapi: false do
      [ ".png", ".webp" ].each do |format|
        send_file(image_upload(format: format))

        expect(response).to have_http_status(:created)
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

    # 正方形に切るときは下の端まで読まないことがあるので、横長と縦長でも確かめる
    [ ".jpg", ".png", ".webp" ].product([ [ 600, 600 ], [ 1200, 300 ], [ 300, 1200 ] ]).each do |format, (width, height)|
      it "途中で切れた画像（#{format}・#{width}×#{height}）は 422", openapi: false do
        data = Vips::Image.gaussnoise(width, height).cast(:uchar).write_to_buffer(format)

        send_file(upload(data.byteslice(0, data.bytesize / 2), "photo#{format}"))

        expect_file_error("JPEG・PNG・WebP の画像を選んでください")
      end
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

    # 画素の数が上限内でも、1辺がとても長い PNG（10,000,000×6 など）は、数百 KB でメモリーを使い切る
    [ [ 65_536, 3 ], [ 3, 65_536 ], [ 10_000_000, 6 ] ].each do |width, height|
      it "1辺が 65,535 を超える画像（#{width}×#{height}）は 422", openapi: false do
        data = Vips::Image.black(width, height, bands: 3).write_to_buffer(".png")

        send_file(upload(data, "long.png", "image/png"))

        expect_file_error("画像の縦横が大きすぎます")
      end
    end

    it "ファイルがない・文字が送られたら 422", openapi: false do
      post "/api/media/icons"
      expect_file_error("JPEG・PNG・WebP の画像を選んでください")

      post "/api/media/icons", params: { file: "photo.jpg" }
      expect_file_error("JPEG・PNG・WebP の画像を選んでください")
    end
  end
end
