require "rails_helper"

# 本の入力の決まり（book.md 4.3・6章）
RSpec.describe Book do
  def book(**attributes)
    described_class.new({ source: "manual", title: "テストの本" }.merge(attributes))
  end

  def errors_of(record)
    record.valid?
    record.errors.group_by_attribute.transform_values { |list| list.first.message }
  end

  describe "本の入手元" do
    it "NDL と手入力を source の文字列 enum に定義する" do
      expect(described_class.defined_enums["source"]).to eq("ndl" => "ndl", "manual" => "manual")
    end

    it "NDL の本は ndl_id があれば有効" do
      expect(book(source: "ndl", ndl_id: "033816429")).to be_valid
    end

    it "手入力の本は ndl_id がなくても有効" do
      expect(book(source: "manual", ndl_id: nil)).to be_valid
    end

    [ nil, "", "other" ].each do |value|
      it "source が #{value.inspect} ならバリデーションエラーになる" do
        record = book(source: value)

        expect(record).not_to be_valid
        expect(record.errors[:source]).not_to be_empty
      end
    end
  end

  describe "そろえ方" do
    it "題名・著者・出版社の前後の空白（全角も）を取る" do
      record = book(title: "　夜のピクニック ", authors: " 恩田 陸　", publisher: " 新潮社 ")

      expect(record).to have_attributes(title: "夜のピクニック", authors: "恩田 陸", publisher: "新潮社")
    end

    it "空白だけの著者・出版社は nil にする" do
      expect(book(authors: "　", publisher: "  ")).to have_attributes(authors: nil, publisher: nil)
    end

    it "ISBN は13けたにそろえて isbn13 に入れる" do
      expect(book(isbn: "4-19-894979-4").isbn13).to eq("9784198949792")
    end

    it "空白だけの ISBN は、ないのと同じ" do
      record = book(isbn: "　")

      expect(record.isbn13).to be_nil
      expect(record).to be_valid
    end
  end

  describe "確かめ" do
    {
      "題名がない" => [ { title: nil }, :title, "題名を入力してください" ],
      "題名が空白だけ" => [ { title: "　" }, :title, "題名を入力してください" ],
      "題名が501文字" => [ { title: "あ" * 501 }, :title, "題名は500文字以内で入力してください" ],
      "著者が501文字" => [ { authors: "あ" * 501 }, :authors, "著者は500文字以内で入力してください" ],
      "出版社が256文字" => [ { publisher: "あ" * 256 }, :publisher, "出版社は255文字以内で入力してください" ],
      "出版年が999" => [ { published_year: 999 }, :published_year, "出版年を正しく入力してください" ],
      "出版年が数字でない" => [ { published_year: "abc" }, :published_year, "出版年を正しく入力してください" ],
      "出版年が小数" => [ { published_year: 2024.5 }, :published_year, "出版年を正しく入力してください" ],
      "出版年が大きすぎる" => [ { published_year: 99_999 }, :published_year, "出版年を正しく入力してください" ],
      "ISBN の番号が正しくない" => [ { isbn: "9784198949793" }, :isbn, "ISBN を正しく入力してください" ],
      "ISBN の形でない" => [ { isbn: "123" }, :isbn, "ISBN を正しく入力してください" ]
    }.each do |label, (attributes, field, message)|
      it "#{label} は断る" do
        expect(errors_of(book(**attributes))).to eq(field => message)
      end
    end

    it "上限ちょうどの長さは通る" do
      expect(book(title: "あ" * 500, authors: "い" * 500, publisher: "う" * 255)).to be_valid
    end

    it "絵文字も1文字と数える" do
      expect(book(title: "📚" * 500)).to be_valid
    end

    it "出版年は1000から来年まで（日本時間で数える）" do
      # UTC では 2026年でも、日本では 2027年1月1日
      travel_to Time.utc(2026, 12, 31, 15, 0, 0) do
        expect(book(published_year: 1000)).to be_valid
        expect(book(published_year: 2028)).to be_valid
        expect(errors_of(book(published_year: 2029))).to include(:published_year)
      end
    end

    it "出版年はなくてもよい" do
      expect(book(published_year: nil)).to be_valid
      expect(book(published_year: "")).to be_valid
    end
  end
end
