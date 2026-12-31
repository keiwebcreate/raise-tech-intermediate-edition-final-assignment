require "rails_helper"

RSpec.describe LoginAttemptLimiter, :memory_cache do
  it "同じ /64 の別住所の失敗10回で、3つ目の住所も止める" do
    5.times do
      described_class.new("2001:db8:1:2:3:4:5:6").record_failure
      described_class.new("2001:DB8:1:2::9").record_failure
    end

    expect(described_class.new("2001:db8:1:2::10")).to be_blocked
  end

  it "IPv4 mapped IPv6 と IPv4 の失敗を合わせて数える" do
    5.times do
      described_class.new("::ffff:198.51.100.7").record_failure
      described_class.new("198.51.100.7").record_failure
    end

    expect(described_class.new("198.51.100.7")).to be_blocked
    expect(described_class.new("::ffff:198.51.100.7")).to be_blocked
  end

  it "隣の /64 は別に数える" do
    limiter = described_class.new("2001:db8:1:2::1")
    10.times { limiter.record_failure }

    expect(limiter).to be_blocked
    expect(described_class.new("2001:db8:1:3::1")).not_to be_blocked
  end

  it "別々の IPv4 mapped IPv6 は別に数える" do
    limiter = described_class.new("::ffff:198.51.100.7")
    10.times { limiter.record_failure }

    expect(limiter).to be_blocked
    expect(described_class.new("::ffff:198.51.100.8")).not_to be_blocked
  end

  it "IPv4 のキャッシュキーは今までと同じ" do
    described_class.new("198.51.100.7").record_failure

    expect(Rails.cache.read("login_failures:198.51.100.7")).to eq(1)
  end

  [ "", nil, "abc" ].each do |ip|
    it "#{ip.inspect} でも例外を出さず、元のキーで数える" do
      limiter = described_class.new(ip)

      expect(limiter).not_to be_blocked
      expect { limiter.record_failure }.not_to raise_error
      expect(Rails.cache.read("login_failures:#{ip}")).to eq(1)
      9.times { limiter.record_failure }
      expect(limiter).to be_blocked
    end
  end
end
