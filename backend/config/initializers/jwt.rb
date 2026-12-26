# JWT（アクセストークン）に署名する鍵。Rails.configuration.x.jwt_secret で読む
# 本番：環境変数 HONTOMO_JWT_SECRET（32バイト以上。AWS の Parameter Store）。ないか短ければ起動しない
# 開発・テスト・CI：Rails の secret_key_base から自動で作る（PC の設定を増やさない）
Rails.application.config.x.jwt_secret =
  if Rails.env.production?
    secret = ENV["HONTOMO_JWT_SECRET"].to_s
    raise "環境変数 HONTOMO_JWT_SECRET（32バイト以上）を設定してください" if secret.bytesize < 32

    secret
  else
    Rails.application.key_generator.generate_key("hontomo jwt", 32)
  end
