require "rails_helper"

# アクセストークン（JWT・HS256・15分。authentication.md 7.1）
RSpec.describe AccessToken do
  let(:user) { Struct.new(:id).new(42) }
  let(:secret) { Rails.configuration.x.jwt_secret }

  def encode(payload, key: secret, algorithm: "HS256")
    JWT.encode(payload, key, algorithm)
  end

  def valid_payload
    { "sub" => "42", "iat" => Time.now.to_i, "exp" => Time.now.to_i + 900 }
  end

  it "発行したトークンからユーザーの id が読める" do
    expect(described_class.user_id_from(described_class.issue(user))).to eq(42)
  end

  it "中身は sub（文字列）・iat・exp（15分後）で、HS256 で署名する" do
    freeze_time do
      payload, header = JWT.decode(described_class.issue(user), secret, true, algorithms: [ "HS256" ])

      expect(payload).to eq("sub" => "42", "iat" => Time.now.to_i, "exp" => Time.now.to_i + 900)
      expect(header["alg"]).to eq("HS256")
    end
  end

  it "15分の直前は有効" do
    freeze_time
    token = described_class.issue(user)

    travel 15.minutes - 1.second

    expect(described_class.user_id_from(token)).to eq(42)
  end

  it "15分ちょうどで期限切れ" do
    freeze_time
    token = described_class.issue(user)

    travel 15.minutes

    expect(described_class.user_id_from(token)).to be_nil
  end

  it "別の鍵で署名したものは断る" do
    expect(described_class.user_id_from(encode(valid_payload, key: "x" * 32))).to be_nil
  end

  it "署名なし（alg: none）は断る" do
    expect(described_class.user_id_from(encode(valid_payload, key: nil, algorithm: "none"))).to be_nil
  end

  %w[exp sub].each do |claim|
    it "#{claim} がないものは断る" do
      expect(described_class.user_id_from(encode(valid_payload.except(claim)))).to be_nil
    end
  end

  it "sub が数でないものは断る" do
    expect(described_class.user_id_from(encode(valid_payload.merge("sub" => "abc")))).to be_nil
  end

  it "nil・空・でたらめな文字列は nil" do
    expect([ nil, "", "abc", "a.b.c" ].map { |value| described_class.user_id_from(value) }).to all(be_nil)
  end
end
