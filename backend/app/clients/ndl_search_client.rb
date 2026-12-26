# NDL サーチ（国立国会図書館サーチ）の OpenSearch を呼んで、本の並びにする（detailed-design.md 7.2）
class NdlSearchClient
  URL = "https://ndlsearch.ndl.go.jp/api/opensearch"
  PER_PAGE = 20
  OPEN_TIMEOUT = 3
  # 「1回の読み取りを待つ長さ」。合計が少し超えるのは許す（book.md 3.2）
  TIMEOUT = 20
  USER_AGENT = "Hontomo/1.0"
  # 本だけ（mediatype）・国立国会図書館の書誌だけ（dpid。CC BY と互換の条件を守るためにも必ず付ける）
  FIXED_PARAMS = { mediatype: "books", dpid: "iss-ndl-opac", cnt: PER_PAGE }.freeze
  # NDL を同時に待つのは、1つのプロセスで2つまで。超えたら待たせない（Puma のスレッドは3本。N-18）
  SLOTS = Concurrent::Semaphore.new(2)
  NAMESPACES = {
    "dc" => "http://purl.org/dc/elements/1.1/",
    "openSearch" => "http://a9.com/-/spec/opensearchrss/1.0/",
    "dcndl" => "http://ndl.go.jp/dcndl/terms/",
    "xsi" => "http://www.w3.org/2001/XMLSchema-instance"
  }.freeze
  # 著者の名前のうしろの生没年（「1964-」「1867-1916」）
  LIFE_DATES = /\A(?=.*\d)[\d\s?.\-–]+\z/
  # 姓に漢字かひらがながあれば日本の名前とみなし、「姓 名」にする
  JAPANESE_SURNAME = /[\p{Han}\p{Hiragana}々]/
  VOLUME_MAX_LENGTH = 100

  class << self
    # field は :title（題名）・:creator（著者）・:isbn。start は何件目から（1から数える）。
    # 返り値は { total:, items: [ { ndl_id:, isbn13:, title:, authors:, publisher:, published_year: } ] }
    def search(field:, term:, start:)
      raise ApiError.book_search_unavailable unless SLOTS.try_acquire

      begin
        parse(get(field => term, idx: start))
      ensure
        SLOTS.release
      end
    end

    # 自動のやり直しはしない（faraday-net_http は Net::HTTP のやり直しも切る）
    def connection
      @connection ||= Faraday.new(url: URL, headers: { "User-Agent" => USER_AGENT },
                                  request: { open_timeout: OPEN_TIMEOUT, timeout: TIMEOUT })
    end

    private

    def get(params)
      response = connection.get(nil, params.merge(FIXED_PARAMS))
      unavailable!("status=#{response.status}") unless response.success?

      response.body
    rescue Faraday::Error => e
      unavailable!(e.class.name)
    end

    # ログには理由だけを出す（検索の言葉や返事の中身は出さない）
    def unavailable!(reason)
      Rails.logger.warn("NDL の検索に失敗: #{reason}")
      raise ApiError.book_search_unavailable
    end

    def parse(body)
      document = Nokogiri::XML(body) { |config| config.strict.nonet }
      channel = document.at_xpath("/rss/channel")
      unavailable!("not rss") unless channel

      {
        total: channel.at_xpath("openSearch:totalResults", NAMESPACES)&.text.to_i,
        items: channel.xpath("item").filter_map { |item| parse_item(item) }
      }
    rescue Nokogiri::XML::SyntaxError => e
      unavailable!(e.class.name)
    end

    # 題名か NDL の ID のない行は捨てる
    def parse_item(item)
      ndl_id = text(item, "dc:identifier[@xsi:type='dcndl:NDLBibID']") ||
               item.at_xpath("guid")&.text.to_s[/-I([0-9A-Za-z]+)\z/, 1]
      title = text(item, "dc:title")
      return if ndl_id.blank? || title.blank?

      {
        ndl_id: ndl_id,
        isbn13: isbn13(item),
        title: title_with_volume(title, text(item, "dcndl:volume")),
        authors: authors(item),
        publisher: text(item, "dc:publisher")&.slice(0, Book::PUBLISHER_MAX_LENGTH),
        published_year: published_year(item)
      }
    end

    def text(item, path)
      User.trim(item.at_xpath(path, NAMESPACES)&.text.to_s).presence
    end

    # 上下巻は題名が同じなので、巻を付けて区別する。長いときは、巻を残して題名のほうを切る
    def title_with_volume(title, volume)
      return title[0, Book::TITLE_MAX_LENGTH] unless volume

      volume = volume[0, VOLUME_MAX_LENGTH]
      "#{title[0, Book::TITLE_MAX_LENGTH - volume.length - 1]} #{volume}"
    end

    def authors(item)
      names = item.xpath("dc:creator", NAMESPACES).map { |node| author_name(node.text) }
      names.reject(&:empty?).uniq.join("、")[0, Book::AUTHORS_MAX_LENGTH].presence
    end

    # 「恩田, 陸, 1964-」→「恩田 陸」
    def author_name(value)
      parts = value.split(",").map { |part| User.trim(part) }.reject(&:empty?)
      parts.pop while parts.size > 1 && parts.last.match?(LIFE_DATES)
      japanese = parts.size == 2 && parts.first.match?(JAPANESE_SURNAME)
      parts.join(japanese ? " " : ", ")
    end

    def published_year(item)
      year = text(item, "dc:date").to_s[/\d{4}/]&.to_i
      year if year&.between?(Book::PUBLISHED_YEAR_MIN, Book.max_published_year)
    end

    # 正しい最初の1つを13けたにする
    def isbn13(item)
      item.xpath("dc:identifier[@xsi:type='dcndl:ISBN']", NAMESPACES)
          .lazy.filter_map { |node| Isbn.normalize(node.text) }.first
    end
  end
end
