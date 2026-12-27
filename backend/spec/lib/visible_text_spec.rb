require "rails_helper"

RSpec.describe "見える文字の確かめ" do
  [ nil, "", " ", "\u3164", "\u200B", "\u2800", "　\u3164 \u200B\u2800\n" ].each do |text|
    it "#{text.inspect} に見える文字はない" do
      expect(VisibleText.any?(text)).to be(false)
    end
  end

  [ "👨‍👩‍👧", "❤️", "あ\u200B" ].each do |text|
    it "#{text.inspect} には見える文字がある" do
      expect(VisibleText.any?(text)).to be(true)
    end
  end
end
