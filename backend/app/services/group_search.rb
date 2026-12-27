# グループを探す（group.md 4.2・7章）。名前の部分一致で、新しく作られた順に20件ずつ。言葉がなければ全部
class GroupSearch
  MAX_QUERY_LENGTH = 50

  class << self
    # query・cursor は問い合わせの値のまま受ける。400（目印・言葉の形）→ 422（長さ）の順に確かめる。
    # [ グループの並び, nextCursor ] を返す
    def call(query:, cursor:)
      position = PageCursor.decode(cursor, t: :time, i: :id)
      word = normalize(query)

      PageCursor.paginate(rows(word, position)) { |last| { t: last.created_at, i: last.id } }
    end

    private

    # 長さは NFKC でそろえる前に数える（画面と同じ数にする）
    def normalize(query)
      raise ApiError.bad_request unless query.nil? || (query.is_a?(String) && query.valid_encoding?)

      word = User.trim(query.to_s)
      if word.length > MAX_QUERY_LENGTH
        raise ApiError.validation(field: "q", message: "検索する言葉は50文字以内で入力してください")
      end

      TextNormalizer.call(word)
    end

    def rows(word, position)
      scope = Group.includes(:owner)
      # % と _ はただの文字にする
      scope = scope.where("name_normalized LIKE ?", "%#{Group.sanitize_sql_like(word)}%") unless word.empty?
      scope = scope.merge(older_than(position)) if position
      scope.order(created_at: :desc, id: :desc).limit(PageCursor::FETCH_SIZE).to_a
    end

    def older_than(position)
      table = Group.arel_table
      Group.where(table[:created_at].lt(position[:t])
                                    .or(table[:created_at].eq(position[:t]).and(table[:id].lt(position[:i]))))
    end
  end
end
