require "rails_helper"

# 本棚に入れる・記録を変える（book.md 5.3・8章）
RSpec.describe BookshelfRecorder do
  let(:user) { create(:user) }
  let(:book) { create(:book) }

  def record(**attributes)
    described_class.call(user: user, book: book,
                         attributes: { status: "reading", rating: nil, review: nil, is_public: true }.merge(attributes))
  end

  it "記録がなければ作る" do
    entry = record(review: "読み始めた")

    expect(entry).to be_persisted
    expect(entry).to have_attributes(user_id: user.id, book_id: book.id, status: "reading", review: "読み始めた")
  end

  it "あれば同じ記録を変える（2件にしない）" do
    first = record

    second = record(status: "read", rating: 4, is_public: false)

    expect(second.id).to eq(first.id)
    expect(second).to have_attributes(status: "read", rating: 4, is_public: false)
    expect(BookshelfEntry.count).to eq(1)
  end

  it "送られなかった星・感想は消える（M-04 は全部の項目を送る）" do
    record(status: "read", rating: 5, review: "名作")

    entry = record(status: "read")

    expect(entry).to have_attributes(rating: nil, review: nil)
  end

  it "isPublic が true/false でないときは入力の誤り（勝手に公開にしない）" do
    [ nil, "true", "false", 1 ].each do |value|
      expect { record(is_public: value) }.to raise_error(ActiveRecord::RecordInvalid) do |error|
        expect(error.record.errors[:is_public]).to eq([ "公開か自分だけかを選んでください" ])
      end
    end
    expect(BookshelfEntry.count).to eq(0)
  end

  it "他人の同じ本の記録は変わらない" do
    other = create(:bookshelf_entry, book: book, status: "read", review: "他人の感想")

    record(review: "自分の感想")

    expect(other.reload.review).to eq("他人の感想")
  end
end
