# ユーザー検索（user-search.md 3章・7章）。ユーザー名と表示名の一部で探し、決まった順に20件ずつ返す
class UserSearch
  MAX_QUERY_LENGTH = 50
  MATCH = "users.username LIKE :part OR users.display_name_normalized LIKE :part".freeze
  # ① ユーザー名が同じ → ② どちらかが言葉で始まる → ③ そのほか。同じ順位はフォロワーの多い順、先に登録した順
  SORT_ORDER = <<~SQL.squish.freeze
    CASE WHEN users.username = :word THEN 0
         WHEN users.username LIKE :head OR users.display_name_normalized LIKE :head THEN 1
         ELSE 2 END,
    (SELECT COUNT(*) FROM follows WHERE follows.following_id = users.id) DESC,
    users.id
  SQL

  class << self
    # query・cursor は問い合わせの値のまま受ける。400（目印・言葉の形）→ 422（長さ）の順に確かめる。
    # [ 人の並び, nextCursor ] を返す
    def call(query:, cursor:)
      start = PageCursor.decode(cursor, i: :id)&.fetch(:i) || 1 # 何件目から（1から数える）
      word = normalize(query)
      return [ [], nil ] if word.empty?

      PageCursor.paginate(rows(word, start)) { { i: start + PageCursor::PAGE_SIZE } }
    end

    private

    # 前後の空白 → 先頭の @ を1つ → 空白、の順に取る。長さは NFKC でそろえる前に数える（画面と同じ数にする）
    def normalize(query)
      raise ApiError.bad_request unless query.nil? || (query.is_a?(String) && query.valid_encoding?)

      word = User.trim(User.trim(query.to_s).sub(/\A[@＠]/, ""))
      if word.length > MAX_QUERY_LENGTH
        raise ApiError.validation(field: "q", message: "検索する言葉は50文字以内で入力してください")
      end

      TextNormalizer.call(word)
    end

    # 返事に出す列だけを読む。LIKE に渡す言葉は % と _ をただの文字にする（= に渡す言葉はそのまま）
    def rows(word, start)
      escaped = User.sanitize_sql_like(word)
      User.select(:id, :username, :display_name, :icon_image_key, :bio)
          .where(MATCH, part: "%#{escaped}%")
          .order(Arel.sql(SORT_ORDER, word: word, head: "#{escaped}%"))
          .offset(start - 1).limit(PageCursor::FETCH_SIZE).to_a
    end
  end
end
