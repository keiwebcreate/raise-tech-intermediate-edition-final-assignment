require "rails_helper"

# 本を探す（book.md 5.1・8章、detailed-design.md 7.2）。本物の NDL は呼ばない
RSpec.describe BookSearch, :memory_cache do
  let(:me) { create(:user) }

  def search(q: "愚かな薔薇", by: nil, cursor: nil)
    described_class.call(query: q, by: by, cursor: cursor, user: me)
  end

  def cursor_at(start)
    PageCursor.encode(i: start)
  end

  def expect_code(code, &block)
    expect(&block).to raise_error(ApiError) { |error| expect(error.code).to eq(code) }
  end

  def requested(params)
    a_request(:get, NdlStubs::NDL_URL).with(query: hash_including(params))
  end

  describe "探し方" do
    before { stub_ndl }

    it "初期は題名で探す" do
      search

      expect(requested("title" => "愚かな薔薇")).to have_been_made
    end

    it "by=author は著者で探す" do
      search(q: "恩田 陸", by: "author")

      expect(requested("creator" => "恩田 陸")).to have_been_made
    end

    it "ISBN の形なら、by に関係なく13けたにして探す" do
      search(q: "4-19-894979-4", by: "author")

      expect(requested("isbn" => "9784198949792")).to have_been_made
    end

    it "前後と間の空白（全角も）はそろえる" do
      search(q: "　恩田　　陸 ", by: "author")

      expect(requested("creator" => "恩田 陸")).to have_been_made
    end

    it "言葉がそろうと同じ検索になる（全角の英数字）" do
      search(q: "ＡＢＣ")
      search(q: " abc ".upcase)

      expect(requested("title" => "ABC")).to have_been_made.once
    end
  end

  describe "入力の確かめ" do
    it "知らない by は 400（言葉が空でも、先に 400）" do
      expect_code("BAD_REQUEST") { search(q: "", by: "publisher") }
    end

    it "読めない cursor は 400" do
      expect_code("BAD_REQUEST") { search(cursor: "%%%") }
    end

    it "500件より先の目印は 400" do
      expect_code("BAD_REQUEST") { search(cursor: cursor_at(501)) }
    end

    it "言葉が文字でない（配列）は 400" do
      expect_code("BAD_REQUEST") { search(q: [ "a" ]) }
    end

    [ "", "　", "あ" * 101, nil ].each do |query|
      it "言葉が #{query.inspect[0, 10]} のときは q の 422" do
        expect { search(q: query) }.to raise_error(ApiError) { |error|
          expect(error.code).to eq("VALIDATION_ERROR")
          expect(error.errors).to eq([ { field: "q", message: "検索する言葉は100文字以内で入力してください" } ])
        }
      end
    end

    it "100文字は通る" do
      stub_ndl

      expect { search(q: "あ" * 100) }.not_to raise_error
    end
  end

  describe "続き" do
    before { stub_ndl(name: "search_authors") }

    def next_start(result)
      PageCursor.decode(result.next_cursor, i: :id)&.fetch(:i)
    end

    it "総件数が残っていれば、次の20件の目印を返す（行を捨てていても）" do
      expect(next_start(search)).to eq(21)
    end

    it "目印の番号から探す" do
      search(cursor: cursor_at(21))

      expect(requested("idx" => "21")).to have_been_made
    end

    it "最後のページは nil" do
      expect(search(cursor: cursor_at(41)).next_cursor).to be_nil
    end

    it "500件目で終わる" do
      stub_ndl(body: ndl_xml("search_authors").sub(">45<", ">1000<"))

      expect(search(cursor: cursor_at(481)).next_cursor).to be_nil
      expect(next_start(search(cursor: cursor_at(461)))).to eq(481)
    end
  end

  describe "取り込み済みの本" do
    before { stub_ndl }

    it "同じ ISBN の手入力の本にも bookId を付ける" do
      book = create(:book, isbn13: "9784198949792")

      items = search.items

      expect(items.map(&:book_id)).to eq([ book.id, nil, nil ])
    end

    it "NDL の ID が同じ本に bookId を付ける" do
      book = create(:book, source: "ndl", ndl_id: "031864983")

      expect(search.items.map(&:book_id)).to eq([ nil, nil, book.id ])
    end
  end

  describe "自分の本棚の状態" do
    before { stub_ndl }

    it "本棚にある本は myStatus を付ける（他人の記録は付けない）" do
      mine = create(:book, isbn13: "9784198949792")
      other_book = create(:book, isbn13: "9784198949808")
      create(:bookshelf_entry, user: me, book: mine, status: "read", is_public: false)
      create(:bookshelf_entry, book: other_book)

      items = search.items

      expect(items.map(&:my_status)).to eq([ "read", nil, nil ])
      expect(items.map(&:book_id)).to eq([ mine.id, other_book.id, nil ])
    end
  end

  describe "キャッシュ" do
    it "同じ検索は1時間、NDL を呼ばない" do
      request = stub_ndl

      search
      travel 59.minutes
      search

      expect(request).to have_been_requested.once
    end

    it "1時間たつと呼び直す" do
      request = stub_ndl

      search
      travel 61.minutes
      search

      expect(request).to have_been_requested.twice
    end

    it "失敗はとっておかない" do
      stub_request(:get, NdlStubs::NDL_URL).with(query: hash_including({}))
        .to_return({ status: 500 }, { status: 200, body: ndl_xml("search_orokana") })

      expect_code("BOOK_SEARCH_UNAVAILABLE") { search }

      expect(search.items.size).to eq(3)
    end

    it "1件ずつも NDL の ID ごとにとっておく" do
      stub_ndl

      search

      expect(Rails.cache.read("ndl:item:033816429")).to include(title: "愚かな薔薇 上")
    end

    it "返事を返すたびに、1件ずつの期限を延ばす" do
      stub_ndl
      search
      travel 50.minutes
      search # 検索の答えはキャッシュから
      travel 30.minutes

      expect(Rails.cache.read("ndl:item:033816429")).to be_present
    end
  end
end
