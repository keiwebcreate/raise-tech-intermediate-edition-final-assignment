require "rails_helper"

# 同じ本は1冊にまとめて登録する（book.md 5.2）
RSpec.describe BookImporter do
  def manual(**attributes)
    { source: "manual", title: "愚かな薔薇 上" }.merge(attributes)
  end

  def ndl(**attributes)
    { source: "ndl", ndl_id: "033816429", title: "愚かな薔薇 上" }.merge(attributes)
  end

  it "新しい本は作って [ 本, true ] を返す" do
    book, created = described_class.call(manual(isbn: "978-4-19-894979-2"))

    expect(created).to be(true)
    expect(book).to be_persisted
    expect(book.isbn13).to eq("9784198949792")
  end

  it "手入力の本と同じ ISBN を取り込むと、1冊のまま" do
    existing, = described_class.call(manual(isbn: "9784198949792"))

    book, created = described_class.call(ndl(isbn: "978-4-19-894979-2"))

    expect([ book, created ]).to eq([ existing, false ])
    expect(Book.count).to eq(1)
  end

  it "ISBN がない本でも、同じ NDL の ID なら1冊のまま" do
    existing, = described_class.call(ndl)

    book, created = described_class.call(ndl)

    expect([ book, created ]).to eq([ existing, false ])
  end

  it "ISBN のない手入力の本は、同じ題名でも別の本" do
    2.times { described_class.call(manual) }

    expect(Book.count).to eq(2)
  end

  it "同じ ISBN の本があれば、題名が空でもその本を返す（もうある、を先に見る）" do
    existing, = described_class.call(manual(isbn: "9784198949792"))

    expect(described_class.call(manual(title: "", isbn: "9784198949792"))).to eq([ existing, false ])
  end

  it "入力の誤りは RecordInvalid" do
    expect { described_class.call(manual(title: "")) }.to raise_error(ActiveRecord::RecordInvalid)
  end

  it "一意の誤りで、探し直しても本がなければ、そのまま投げる" do
    allow(Book).to receive(:new).and_wrap_original do |original, *args|
      original.call(*args).tap { |book| allow(book).to receive(:save!).and_raise(ActiveRecord::RecordNotUnique, "x") }
    end

    expect { described_class.call(manual) }.to raise_error(ActiveRecord::RecordNotUnique)
  end
end
