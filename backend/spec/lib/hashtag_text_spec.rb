require "rails_helper"

# ハッシュタグの決まり（hashtag.md 3章）。表は画面の hashtagText.spec.ts も読む
RSpec.describe HashtagText do
  cases = JSON.parse(Rails.root.join("spec/fixtures/hashtag_cases.json").read)

  describe ".names" do
    cases.fetch("names").each do |text, names|
      it "#{text.inspect} → #{names.inspect}" do
        expect(described_class.names(text)).to eq(names)
      end
    end

    it "nil は空" do
      expect(described_class.names(nil)).to eq([])
    end

    it "長い記号の並びでも時間がかからない" do
      text = "https://" * 2_000 + "#" * 20_000 + "a" * 20_000

      started = Process.clock_gettime(Process::CLOCK_MONOTONIC)

      described_class.names(text)

      expect(Process.clock_gettime(Process::CLOCK_MONOTONIC) - started).to be < 1.0
    end
  end

  describe ".query" do
    cases.fetch("queries").each do |text, word|
      it "#{text.inspect} → #{word.inspect}" do
        expect(described_class.query(text)).to eq(word)
      end
    end

    # NFKC は、結合する記号が長く続くと時間がかかる。サーバーだけの守り（画面は30文字で止める）
    it "280文字を超える言葉は、そろえずに空にする" do
      expect(described_class.query("#" * 278 + "sf")).to eq("sf")
      expect(TextNormalizer).not_to receive(:call)

      expect(described_class.query("a" + "\u0301" * 280)).to eq("")
    end
  end
end
