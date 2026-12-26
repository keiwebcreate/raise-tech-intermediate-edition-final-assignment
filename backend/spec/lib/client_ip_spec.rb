require "rails_helper"

# 接続元の IP（detailed-design.md 4.4）。本番だけ CloudFront が付ける CloudFront-Viewer-Address を読む
RSpec.describe ClientIp do
  def request_with(viewer_address: nil, forwarded_for: nil, remote_addr: "10.0.0.5")
    env = Rack::MockRequest.env_for("/", "REMOTE_ADDR" => remote_addr)
    env["HTTP_CLOUDFRONT_VIEWER_ADDRESS"] = viewer_address if viewer_address
    env["HTTP_X_FORWARDED_FOR"] = forwarded_for if forwarded_for
    ActionDispatch::Request.new(env)
  end

  def ip_from(trust: true, **headers)
    described_class.from(request_with(**headers), trust_cloudfront: trust)
  end

  it "IPv4 はポートを取って返す" do
    expect(ip_from(viewer_address: "203.0.113.7:51234")).to eq("203.0.113.7")
  end

  it "IPv6（角かっこなし）はポートを取って返す" do
    expect(ip_from(viewer_address: "2001:db8::1:51234")).to eq("2001:db8::1")
  end

  it "IPv6（角かっこあり）も読める" do
    expect(ip_from(viewer_address: "[2001:db8::1]:51234")).to eq("2001:db8::1")
  end

  it "おかしな値は remote_ip にする" do
    expect(ip_from(viewer_address: "not-an-address:80", remote_addr: "198.51.100.9")).to eq("198.51.100.9")
  end

  it "利用者が付けた偽の X-Forwarded-For は使わない" do
    expect(ip_from(viewer_address: "203.0.113.7:51234", forwarded_for: "1.2.3.4")).to eq("203.0.113.7")
  end

  it "無効（開発・テスト）なら CloudFront のヘッダーを読まず remote_ip" do
    expect(ip_from(trust: false, viewer_address: "203.0.113.7:51234", remote_addr: "198.51.100.9")).to eq("198.51.100.9")
  end

  it "trust_cloudfront を渡さなければ、設定の値（テストは無効）を使う" do
    request = request_with(viewer_address: "203.0.113.7:51234", remote_addr: "198.51.100.9")

    expect(described_class.from(request)).to eq("198.51.100.9")
  end
end
