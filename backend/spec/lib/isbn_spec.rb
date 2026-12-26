require "rails_helper"

# ISBN を13けたにそろえる部品（book.md 4.3）
RSpec.describe Isbn do
  describe ".normalize" do
    it "13けたはハイフンを取って返す" do
      expect(described_class.normalize("978-4-19-894979-2")).to eq("9784198949792")
    end

    it "10けたは13けたにする" do
      expect(described_class.normalize("4-19-894979-4")).to eq("9784198949792")
    end

    it "末尾が X の10けた（小文字も）" do
      expect(described_class.normalize("0-8044-2957-X")).to eq("9780804429573")
      expect(described_class.normalize("080442957x")).to eq("9780804429573")
    end

    it "979 で始まる13けた" do
      expect(described_class.normalize("979-10-90636-07-1")).to eq("9791090636071")
    end

    it "全角の数字・ハイフン・空白をそろえる" do
      expect(described_class.normalize("　９７８－４－１９－８９４９７９－２　")).to eq("9784198949792")
      expect(described_class.normalize("978‐4 19 894979 2")).to eq("9784198949792")
    end

    {
      "13けたのチェックディジットの誤り" => "9784198949793",
      "10けたのチェックディジットの誤り" => "4198949795",
      "978・979 で始まらない" => "9772198949792",
      "けたが足りない" => "978419894979",
      "文字が混ざる" => "978419894979a",
      "空" => "",
      "nil" => nil
    }.each do |label, text|
      it "#{label} は nil" do
        expect(described_class.normalize(text)).to be_nil
      end
    end
  end

  describe ".clean" do
    it "ハイフン・空白・全角をそろえた形にする" do
      expect(described_class.clean("４-19-894979-x")).to eq("419894979X")
    end
  end

  describe ".shaped?" do
    it "10けた・13けたの数字の形なら true（チェックディジットは見ない）" do
      expect(described_class.shaped?("978-4-19-894979-3")).to be(true)
      expect(described_class.shaped?("4198949794")).to be(true)
    end

    it "それ以外は false" do
      expect(described_class.shaped?("愚かな薔薇")).to be(false)
      expect(described_class.shaped?("2024")).to be(false)
      expect(described_class.shaped?(nil)).to be(false)
    end
  end
end
