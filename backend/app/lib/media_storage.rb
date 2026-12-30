# S3 とのやりとりはここだけで行う（画像の保存・移す・消す・期限付き URL）。設定は config/initializers/s3.rb
class MediaStorage
  URL_EXPIRES_IN = 1.hour # 見るための URL の期限（detailed-design.md 2.8）
  UPLOAD_URL_EXPIRES_IN = 15.minutes # 動画を直接送るための URL の期限
  DELETE_LIMIT = 1000     # DeleteObjects が1回に消せる数

  # 写す元・読む元がない（一時置き場は1日で消える）
  class NotFound < StandardError; end

  # 消せなかったファイルがある
  class DeleteFailed < StandardError
    attr_reader :keys

    def initialize(keys)
      super("S3 のファイルを消せませんでした（#{keys.size}件）")
      @keys = keys
    end
  end

  class << self
    def put(key:, body:, content_type:)
      client.put_object(bucket: bucket, key: key, body: body, content_type: content_type)
    end

    def copy(from:, to:)
      client.copy_object(bucket: bucket, key: to, copy_source: "#{bucket}/#{from}")
    rescue Aws::S3::Errors::NoSuchKey
      raise NotFound
    end

    def delete(keys)
      failed = keys.each_slice(DELETE_LIMIT).flat_map do |slice|
        # DeleteObjects は、1つずつの失敗があっても成功の返事になるので、errors を見る
        response = client.delete_objects(bucket: bucket, delete: { objects: slice.map { |key| { key: key } }, quiet: true })
        response.errors.map(&:key)
      end
      raise DeleteFailed.new(failed) if failed.any?
    end

    # 期限付き URL。作るだけで、S3 は呼ばない
    def url(key)
      presigner.presigned_url(:get_object, bucket: bucket, key: key, expires_in: URL_EXPIRES_IN.to_i)
    end

    # ブラウザから S3 へ直接送る（PUT）ための期限付き URL。作るだけで、S3 は呼ばない
    # ★whitelist_headers を外さない。SDK の初めの設定は content-length を署名に入れないので、
    #   外すと、申告より大きいファイルを送れてしまう
    def upload_url(key, content_type:, size:)
      presigner.presigned_url(:put_object, bucket: bucket, key: key, content_type: content_type, content_length: size,
                                           expires_in: UPLOAD_URL_EXPIRES_IN.to_i,
                                           whitelist_headers: [ "content-length" ])
    end

    # 置いてあるファイルの大きさ（バイト）。中身は読まない。もうなければ NotFound
    def size(key)
      client.head_object(bucket: bucket, key: key).content_length
    rescue Aws::S3::Errors::NoSuchKey, Aws::S3::Errors::NotFound
      raise NotFound
    end

    # to（ファイルのパス）へ書き出す。中身をメモリーに載せない。もうなければ NotFound
    def download(key, to:)
      client.get_object(bucket: bucket, key: key, response_target: to)
    rescue Aws::S3::Errors::NoSuchKey, Aws::S3::Errors::NotFound
      raise NotFound
    end

    def client
      @client ||= build_client(config[:endpoint])
    end

    # 設定を替えたとき（テスト）に作り直す
    def reset!
      @client = @presigner = nil
    end

    private

    def presigner
      @presigner ||= Aws::S3::Presigner.new(client: build_client(config[:public_endpoint]))
    end

    def build_client(endpoint)
      options = { region: config[:region], stub_responses: config[:stub] }
      if endpoint
        # S3Mock は鍵を確かめない。AWS の本物の鍵は使わない
        options.merge!(endpoint: endpoint, force_path_style: true,
                       credentials: Aws::Credentials.new("s3mock", "s3mock"))
      end
      Aws::S3::Client.new(**options)
    end

    def bucket
      config[:bucket]
    end

    def config
      Rails.configuration.x.s3
    end
  end
end
