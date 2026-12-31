require "rails_helper"

RSpec.describe "本番 DB の TLS 設定" do
  let(:settings) { ActiveSupport::ConfigurationFile.parse(Rails.root.join("config/database.yml")) }
  let(:ca_path) { "/rails/config/certs/rds-global-bundle.pem" }

  %w[primary cache queue].each do |name|
    it "production の #{name} は証明書と接続先の名前を確かめる" do
      tls = settings.fetch("production").fetch(name).slice("ssl_mode", "ssl_ca")
      expect(tls).to eq("ssl_mode" => "verify_identity", "ssl_ca" => ca_path)
    end

    it "#{name} の設定は Trilogy に VERIFY_IDENTITY と CA を渡す" do
      config = settings.fetch("production").fetch(name).deep_symbolize_keys
      received_tls = nil
      allow(Trilogy).to receive(:new) do |options|
        received_tls = options.slice(:ssl_mode, :ssl_ca)
        double("接続しないクライアント")
      end

      ActiveRecord::ConnectionAdapters::TrilogyAdapter.new_client(config)

      # 接続設定全体を失敗の差分に出すと秘密の値も表示されるので、TLS の2項目だけ比べる
      expect(received_tls).to eq(ssl_mode: Trilogy::SSL_VERIFY_IDENTITY, ssl_ca: ca_path)
    end

    it "#{name} の CA は Dockerfile の ADD の行き先と一致する" do
      dockerfile = Rails.root.join("Dockerfile").read
      destination = dockerfile.lines.find { |line| line.start_with?("ADD ") && line.include?("global-bundle.pem") }.split.last

      expect(destination).to eq(ca_path)
      expect(settings.fetch("production").fetch(name).fetch("ssl_ca", nil)).to eq(destination)
    end
  end

  %w[development test].each do |environment|
    it "#{environment} には TLS の設定を足さない" do
      expect(settings.fetch(environment)).not_to have_key("ssl_mode")
      expect(settings.fetch(environment)).not_to have_key("ssl_ca")
    end
  end
end
