require "rails_helper"

# S3 は本当には呼ばない（テストの設定は stub_responses。config/initializers/s3.rb）
RSpec.describe MediaStorage do
  def requests
    described_class.client.api_requests.map { |request| [ request[:operation_name], request[:params] ] }
  end

  it "テストでは、環境変数に関係なく決まったバケットを使う" do
    expect(Rails.configuration.x.s3[:bucket]).to eq("hontomo-test")
  end

  describe ".put" do
    it "キーと中身と種類を付けて保存する" do
      described_class.put(key: "tmp/1/a.webp", body: "中身", content_type: "image/webp")

      operation, params = requests.last
      expect(operation).to eq(:put_object)
      expect(params).to include(bucket: "hontomo-test", key: "tmp/1/a.webp", content_type: "image/webp")
    end
  end

  describe ".copy" do
    it "同じバケットの中で写す" do
      described_class.copy(from: "tmp/1/a.webp", to: "covers/b.webp")

      operation, params = requests.last
      expect(operation).to eq(:copy_object)
      expect(params).to include(bucket: "hontomo-test", key: "covers/b.webp",
                                copy_source: "hontomo-test/tmp/1/a.webp")
    end

    it "写す元がなければ MediaStorage::NotFound" do
      described_class.client.stub_responses(:copy_object, "NoSuchKey")

      expect { described_class.copy(from: "tmp/1/none.webp", to: "covers/b.webp") }
        .to raise_error(MediaStorage::NotFound)
    end
  end

  describe ".delete" do
    it "1回に1,000個までに分けて消す" do
      described_class.delete((1..1001).map { |i| "covers/#{i}.webp" })

      deletes = requests.select { |operation, _| operation == :delete_objects }
      expect(deletes.map { |_, params| params[:delete][:objects].size }).to eq([ 1000, 1 ])
    end

    it "キーがなければ何も呼ばない" do
      described_class.delete([])

      expect(requests).to be_empty
    end

    it "一部が消せなければ DeleteFailed（消せなかったキーを持つ）" do
      # DeleteObjects は、1つずつの失敗があっても 200 を返す
      described_class.client.stub_responses(:delete_objects,
                                            { errors: [ { key: "covers/b.webp", code: "InternalError" } ] })

      expect { described_class.delete([ "covers/a.webp", "covers/b.webp" ]) }
        .to raise_error(MediaStorage::DeleteFailed) { |error| expect(error.keys).to eq([ "covers/b.webp" ]) }
    end
  end

  describe ".url" do
    around do |example|
      original = Rails.configuration.x.s3
      Rails.configuration.x.s3 = original.merge(endpoint: "http://s3:9090", public_endpoint: "http://127.0.0.1:9091")
      described_class.reset!
      example.run
    ensure
      Rails.configuration.x.s3 = original
      described_class.reset!
    end

    it "ブラウザから届く住所で、1時間の期限付き URL を作る" do
      url = URI.parse(described_class.url("covers/a.webp"))

      expect("#{url.host}:#{url.port}").to eq("127.0.0.1:9091")
      expect(url.path).to eq("/hontomo-test/covers/a.webp")
      expect(URI.decode_www_form(url.query).to_h).to include("X-Amz-Expires" => "3600")
    end
  end
end

RSpec.describe MediaStorage, "動画の直接送信と読み取り" do
  it "ブラウザの住所で15分・大きさと種類を署名し、S3を呼ばない" do
    original = Rails.configuration.x.s3
    Rails.configuration.x.s3 = original.merge(endpoint: "http://s3:9090", public_endpoint: "http://127.0.0.1:9091")
    described_class.reset!
    url = URI.parse(described_class.upload_url("tmp/1/video.mp4", content_type: "video/mp4", size: 123))
    expect([ url.host, url.port, url.path ]).to eq([ "127.0.0.1", 9091, "/hontomo-test/tmp/1/video.mp4" ])
    expect(URI.decode_www_form(url.query).to_h).to include("X-Amz-Expires" => "900",
      "X-Amz-SignedHeaders" => "content-length;content-type;host")
    expect(described_class.client.api_requests).to be_empty
  ensure
    Rails.configuration.x.s3 = original
    described_class.reset!
  end

  it "署名は大きさと種類を変えると変わる" do
    freeze_time do
      first = described_class.upload_url("tmp/1/video.mp4", content_type: "video/mp4", size: 123)
      expect(described_class.upload_url("tmp/1/video.mp4", content_type: "video/mp4", size: 124)).not_to eq(first)
      expect(described_class.upload_url("tmp/1/video.mp4", content_type: "video/quicktime", size: 123)).not_to eq(first)
    end
  end

  it "head_object の content_length を返す" do
    described_class.client.stub_responses(:head_object, content_length: 123)
    expect(described_class.size("tmp/1/video.mp4")).to eq(123)
    expect(described_class.client.api_requests.last[:params]).to include(bucket: "hontomo-test", key: "tmp/1/video.mp4")
  end

  it "get_object は response_target のファイルへ書く" do
    described_class.client.stub_responses(:get_object, body: "video bytes")
    Tempfile.create("download") do |file|
      described_class.download("tmp/1/video.mp4", to: file.path)
      expect(File.binread(file.path)).to eq("video bytes")
      expect(described_class.client.api_requests.last[:params]).to include(bucket: "hontomo-test", key: "tmp/1/video.mp4")
      expect(described_class.client.api_requests.last[:context][:response_target]).to eq(file.path)
    end
  end

  [ "NoSuchKey", "NotFound" ].each do |error|
    it "size の #{error} は NotFound" do
      described_class.client.stub_responses(:head_object, error)
      expect { described_class.size("missing") }.to raise_error(MediaStorage::NotFound)
    end

    it "download の #{error} は NotFound" do
      described_class.client.stub_responses(:get_object, error)
      Tempfile.create("missing") do |file|
        expect { described_class.download("missing", to: file.path) }.to raise_error(MediaStorage::NotFound)
      end
    end
  end
end
