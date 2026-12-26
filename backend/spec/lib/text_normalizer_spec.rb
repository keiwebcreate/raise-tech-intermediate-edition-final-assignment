require "rails_helper"

# 「そろえた形」を作る部品（database-design.md 1.2）。NFKC＋小文字
RSpec.describe TextNormalizer do
  it "全角の英数字は半角の小文字にする" do
    expect(described_class.call("ＴＡＲＯ１２３")).to eq("taro123")
  end

  it "半角カナは全角カナにする" do
    expect(described_class.call("ﾀﾛｳ")).to eq("タロウ")
  end

  it "ひらがなとカタカナは別の文字のまま" do
    expect(described_class.call("たろう")).not_to eq(described_class.call("タロウ"))
  end

  it "nil は空の文字列にする" do
    expect(described_class.call(nil)).to eq("")
  end
end
