require "net/http"
require "securerandom"

# check-production.ps1 が本番の 1回だけのタスクで流す。利用者のデータには触らない
ng = 0
# 例外は種類だけを出す（文に URL の署名などが入りうる）
check = lambda do |name, &block|
  ok, note = begin
    block.call
  rescue StandardError => e
    [ false, e.class.name ]
  end
  ng += 1 unless ok
  puts "CHECK #{ok ? 'OK' : 'NG'} #{name} #{note}"
end

{ "primary" => ActiveRecord::Base, "cache" => SolidCache::Record, "queue" => SolidQueue::Record }.each do |name, base|
  check.call("db-#{name}") do
    tls = base.connection.select_rows("SHOW SESSION STATUS LIKE 'Ssl_version'").dig(0, 1).to_s
    collation = base.connection.select_value("SELECT @@collation_database")
    [ tls.start_with?("TLSv1.") && collation == "utf8mb4_0900_bin", "#{tls} #{collation}" ]
  end
end
check.call("db-connections") do
  max = ActiveRecord::Base.connection.select_value("SELECT @@max_connections").to_i
  used = ActiveRecord::Base.connection.select_rows("SHOW STATUS LIKE 'Threads_connected'").dig(0, 1).to_i
  [ max.positive?, "#{used}/#{max}" ] # 数を記録するだけ。多すぎるかは人が見る
end
check.call("solid-queue") { n = SolidQueue::Process.count; [ n >= 3, "processes=#{n}" ] }

bucket = Rails.configuration.x.s3[:bucket]
presigner = Aws::S3::Presigner.new(client: MediaStorage.client)
id = "deploy-check-#{SecureRandom.hex(8)}"
source = "tmp/#{id}"
type = "text/plain"
prefixes = %w[posts articles drafts icons covers]
http = lambda do |kind, url, body = nil, content_type = nil|
  uri = URI(url)
  request = Net::HTTP.const_get(kind).new(uri)
  request.body = body if body
  request["Content-Type"] = content_type if content_type
  Net::HTTP.start(uri.host, uri.port, use_ssl: uri.scheme == "https") { |c| c.request(request).code }
end
missing = lambda do |&block|
  block.call
  [ false, "no error" ]
rescue MediaStorage::NotFound
  [ true, "NotFound" ]
end
upload = ->(key) { MediaStorage.upload_url(key, content_type: type, size: 5) }

begin
  check.call("s3-put-ok") { c = http.call(:Put, upload.call(source), "hello", type); [ c == "200", c ] }
  check.call("s3-put-size") { c = http.call(:Put, upload.call("#{source}-x"), "hello!", type); [ c == "403", c ] }
  check.call("s3-put-type") { c = http.call(:Put, upload.call("#{source}-x"), "hello", "text/html"); [ c == "403", c ] }
  check.call("s3-get-ok") { c = http.call(:Get, MediaStorage.url(source)); [ c == "200", c ] }
  get_url = presigner.presigned_url(:get_object, bucket: bucket, key: source, expires_in: 2)
  put_url = presigner.presigned_url(:put_object, bucket: bucket, key: "#{source}-x", expires_in: 2)
  sleep 5
  check.call("s3-get-expired") { c = http.call(:Get, get_url); [ c == "403", c ] }
  check.call("s3-put-expired") { c = http.call(:Put, put_url, "hello"); [ c == "403", c ] }
  check.call("s3-missing-copy") { missing.call { MediaStorage.copy(from: "#{source}-none", to: "#{source}-y") } }
  check.call("s3-missing-size") { missing.call { MediaStorage.size("#{source}-none") } }
  prefixes.each do |prefix|
    check.call("s3-#{prefix}") do
      key = "#{prefix}/#{id}"
      MediaStorage.copy(from: source, to: key)
      MediaStorage.delete([ key ])
      missing.call { MediaStorage.size(key) }
    end
  end
ensure
  check.call("s3-cleanup") do
    MediaStorage.delete([ source, "#{source}-x", "#{source}-y", *prefixes.map { |p| "#{p}/#{id}" } ])
    [ true, "" ]
  end
end
exit(ng.zero? ? 0 : 1)
