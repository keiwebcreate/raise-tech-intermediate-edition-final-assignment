require "rails_helper"

# NDL サーチ（OpenSearch）を呼んで、本の一覧にする（detailed-design.md 7.2）。本物は呼ばない
RSpec.describe NdlSearchClient do
  def search(field: :title, term: "愚かな薔薇", start: 1)
    described_class.search(field: field, term: term, start: start)
  end

  def expect_unavailable(&block)
    expect(&block).to raise_error(ApiError) { |error| expect(error.code).to eq("BOOK_SEARCH_UNAVAILABLE") }
  end

  describe "送り方" do
    {
      title: { "title" => "愚かな薔薇" },
      creator: { "creator" => "恩田 陸" },
      isbn: { "isbn" => "9784198949792" }
    }.each do |field, params|
      it "#{field} で探すときは、本だけに絞って20件ずつ送る" do
        request = stub_ndl(query: params.merge("mediatype" => "books", "dpid" => "iss-ndl-opac",
                                                "cnt" => "20", "idx" => "21"))
                  .with(headers: { "User-Agent" => "Hontomo/1.0" })

        search(field: field, term: params.values.first, start: 21)

        expect(request).to have_been_requested
      end
    end

    it "つなぐまで3秒・答えまで20秒で打ち切る" do
      expect(described_class.connection.options).to have_attributes(open_timeout: 3, timeout: 20)
    end
  end

  describe "読み方" do
    it "総件数と本を返し、題名のうしろに巻を付ける" do
      stub_ndl

      result = search

      expect(result[:total]).to eq(3)
      expect(result[:items].map { |item| item[:title] }).to eq([ "愚かな薔薇 上", "愚かな薔薇 下", "愚かな薔薇" ])
      expect(result[:items].first).to eq(ndl_id: "033816429", isbn13: "9784198949792", title: "愚かな薔薇 上",
                                         authors: "恩田 陸", publisher: "徳間書店", published_year: 2024)
    end

    it "返事がバイト列で届いても、UTF-8 の文字列にする" do
      stub_ndl(body: ndl_xml("search_orokana").b)

      title = search[:items].first[:title]

      expect(title.encoding).to eq(Encoding::UTF_8)
      expect(title).to eq("愚かな薔薇 上")
    end

    it "0件は空の並び" do
      stub_ndl(name: "empty")

      expect(search).to eq(total: 0, items: [])
    end

    context "いろいろな形の返事" do
      before { stub_ndl(name: "search_authors") }

      let(:items) { search[:items] }

      def item(title)
        items.find { |entry| entry[:title] == title }
      end

      it "著者は生没年を取り、日本の名前は「姓 名」にして「、」でつなぐ" do
        expect(item("2人の本")[:authors]).to eq("石井 聖岳、森 絵都")
        expect(item("没年の本")[:authors]).to eq("夏目 漱石")
      end

      it "団体の名前・外国の人の名前は、そのまま（生没年は取る）" do
        expect(item("団体の本")[:authors]).to eq("読売新聞社")
        expect(item("外国の本")[:authors]).to eq("Rowling, J. K.、ドイル, アーサー・コナン")
      end

      it "NDL の ID がなければ、guid の -I のうしろを使う" do
        expect(item("guidだけの本")[:ndl_id]).to eq("000000000004")
      end

      it "ISBN は正しい最初の1つを13けたにする" do
        expect(item("誤りの ISBN の本")[:isbn13]).to eq("9784198949792")
      end

      it "範囲の外の出版年は nil" do
        expect(item("没年の本")[:published_year]).to be_nil
      end

      it "題名か ID のない行は捨てる" do
        expect(items.size).to eq(7)
        expect(items.map { |entry| entry[:title] }).not_to include("IDのない本")
      end

      it "長い題名は500文字に切り、巻は残す" do
        title = items.last[:title]

        expect(title.length).to eq(500)
        expect(title).to end_with(" 下")
      end
    end
  end

  describe "失敗は 503" do
    it "答えが遅い" do
      stub_request(:get, NdlStubs::NDL_URL).with(query: hash_including({})).to_raise(Net::ReadTimeout)

      expect_unavailable { search }
    end

    it "つながらない" do
      stub_request(:get, NdlStubs::NDL_URL).with(query: hash_including({})).to_timeout

      expect_unavailable { search }
    end

    [ 429, 500, 503, 400 ].each do |status|
      it "#{status} が返る" do
        stub_ndl(status: status, body: "<error><code>#{status}</code></error>")

        expect_unavailable { search }
      end
    end

    it "壊れた XML" do
      stub_ndl(body: "<rss><channel>")

      expect_unavailable { search }
    end

    it "検索の返事の形でない XML" do
      stub_ndl(body: "<html></html>")

      expect_unavailable { search }
    end

    it "失敗しても、やり直さない" do
      request = stub_ndl(status: 500)

      expect_unavailable { search }
      expect(request).to have_been_requested.once
    end
  end

  describe "同時に待つのは2つまで" do
    it "2つとも使っているときは、NDL を呼ばずにすぐ 503" do
      request = stub_ndl
      2.times { expect(described_class::SLOTS.try_acquire).to be(true) }

      expect_unavailable { search }
      expect(request).not_to have_been_requested
    ensure
      described_class::SLOTS.release(2)
    end

    it "失敗しても枠を返す" do
      stub_ndl(status: 500)

      3.times { expect_unavailable { search } }

      expect(described_class::SLOTS.available_permits).to eq(2)
    end
  end
end
