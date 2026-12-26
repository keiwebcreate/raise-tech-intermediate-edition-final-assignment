# 本を探す（book.md 5.1・8章、detailed-design.md 7.2）。NDL サーチの答えをキャッシュし、取り込み済みかと自分の状態を付ける
class BookSearch
  # API の by の値 → NDL の問い合わせの項目
  FIELDS = { "title" => :title, "author" => :creator }.freeze
  MAX_QUERY_LENGTH = 100
  # NDL は501件目から取れない
  MAX_POSITION = 500
  CACHE_TTL = 1.hour

  Candidate = Data.define(:ndl_id, :isbn13, :title, :authors, :publisher, :published_year, :book_id, :my_status)
  Result = Data.define(:items, :next_cursor)

  class << self
    # query・by・cursor は問い合わせの値のまま受ける。入力の確かめは 400（形）→ 422（言葉）の順
    def call(query:, by:, cursor:, user:)
      field = FIELDS.fetch(by.nil? ? "title" : by) { raise ApiError.bad_request }
      start = start_position(cursor)
      term = normalize(query)
      if Isbn.shaped?(term)
        field = :isbn
        term = Isbn.normalize(term) || Isbn.clean(term)
      end

      found = fetch(field, term, start)
      next_start = start + NdlSearchClient::PER_PAGE
      # 捨てた行があるので、返した件数ではなく総件数で続きを決める
      next_cursor = PageCursor.encode(i: next_start) if next_start <= [ found[:total], MAX_POSITION ].min
      Result.new(items: candidates(found[:items], user), next_cursor: next_cursor)
    end

    # 取り込みが使う。検索のときにとっておいた1件（期限が切れていたら nil）
    def cached_item(ndl_id)
      Rails.cache.read(item_key(ndl_id))
    end

    private

    def start_position(cursor)
      start = PageCursor.decode(cursor, i: :id)&.fetch(:i) || 1
      raise ApiError.bad_request if start > MAX_POSITION

      start
    end

    # 全角の英数字・空白をそろえ、空白の区切りを1つにする（NDL は空白区切りを AND で探す）
    def normalize(query)
      raise ApiError.bad_request unless query.nil? || query.is_a?(String)

      trimmed = User.trim(query.to_s)
      unless trimmed.length.between?(1, MAX_QUERY_LENGTH)
        raise ApiError.validation(field: "q", message: "検索する言葉は100文字以内で入力してください")
      end

      trimmed.unicode_normalize(:nfkc).scan(/[^[:space:]]+/).join(" ")
    end

    # 同じ検索は1時間とっておく（NDL は短い間隔で呼ぶと断る）。失敗は例外になるので、とっておかない
    def fetch(field, term, start)
      key = "ndl:search:#{Digest::SHA256.hexdigest([ field, term, start ].join("\0"))}"
      found = Rails.cache.read(key)
      unless found
        found = NdlSearchClient.search(field: field, term: term, start: start)
        Rails.cache.write(key, found, expires_in: CACHE_TTL)
      end
      keep_items(found[:items])
      found
    end

    # 1件ずつもとっておく。返すたびに書き直して期限を延ばす（検索した直後に取り込みの期限が切れないように）
    def keep_items(items)
      return if items.empty?

      Rails.cache.write_multi(items.to_h { |item| [ item_key(item[:ndl_id]), item ] }, expires_in: CACHE_TTL)
    end

    def item_key(ndl_id)
      "ndl:item:#{ndl_id}"
    end

    # 取り込み済みの本には bookId、自分の本棚にあれば myStatus を付ける。
    # まとめて引き、ISBN → NDL の ID の順に当てる（BookImporter と同じ）
    def candidates(items, user)
      books = Book.where(ndl_id: items.map { |item| item[:ndl_id] })
                  .or(Book.where(isbn13: items.filter_map { |item| item[:isbn13] }))
                  .pluck(:id, :ndl_id, :isbn13)
      by_ndl_id = books.filter_map { |id, ndl_id, _| [ ndl_id, id ] if ndl_id }.to_h
      by_isbn = books.filter_map { |id, _, isbn13| [ isbn13, id ] if isbn13 }.to_h

      statuses = BookshelfEntry.where(user_id: user.id, book_id: books.map(&:first)).pluck(:book_id, :status).to_h
      items.map do |item|
        book_id = by_isbn[item[:isbn13]] || by_ndl_id[item[:ndl_id]]
        Candidate.new(**item, book_id: book_id, my_status: statuses[book_id])
      end
    end
  end
end
