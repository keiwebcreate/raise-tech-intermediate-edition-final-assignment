# 画像を置く S3 の設定。Rails.configuration.x.s3 で読む（使うのは app/lib/media_storage.rb）
# 本番：S3_BUCKET（必須）と AWS_REGION。鍵は持たず、ECS のタスクロールを使う
# 開発・E2E：S3 の代わり（S3Mock）。住所が2つある。Rails からは S3_ENDPOINT（http://s3:9090）、
#   ブラウザに渡す URL は S3_PUBLIC_ENDPOINT（http://127.0.0.1:9091）
# テスト：環境変数は読まず、S3 を呼ばない（stub_responses）。手元と CI で結果が変わらないようにする
Rails.application.config.x.s3 =
  if Rails.env.test?
    { bucket: "hontomo-test", region: "ap-southeast-2", endpoint: nil, public_endpoint: nil, stub: true }
  else
    bucket = ENV["S3_BUCKET"].to_s
    raise "環境変数 S3_BUCKET を設定してください" if Rails.env.production? && bucket.empty?

    endpoint = ENV["S3_ENDPOINT"].presence
    { bucket: bucket.presence || "hontomo-dev", region: ENV["AWS_REGION"].presence || "ap-southeast-2",
      endpoint: endpoint, public_endpoint: ENV["S3_PUBLIC_ENDPOINT"].presence || endpoint, stub: false }
  end
