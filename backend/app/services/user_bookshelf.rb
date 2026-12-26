# 本棚の一覧（book.md 5.6）。他の人には公開の記録だけ。並びは「読了にした日、なければ入れた日」の新しい順
class UserBookshelf
  FILTERS = [ "all", *BookshelfEntry::STATUSES ].freeze
  SORT_ORDER = Arel.sql("COALESCE(bookshelf_entries.finished_at, bookshelf_entries.created_at) DESC, bookshelf_entries.id DESC")
  # 読了の記録だけが finished_at を持つので、1つの式で「読了は読了の日・ほかは入れた日」になる
  AFTER_POSITION = <<~SQL.squish.freeze
    COALESCE(bookshelf_entries.finished_at, bookshelf_entries.created_at) < :t
    OR (COALESCE(bookshelf_entries.finished_at, bookshelf_entries.created_at) = :t AND bookshelf_entries.id < :i)
  SQL

  class << self
    # 値は問い合わせのまま受ける。400（形）→ 404（人）の順に確かめる。[ 記録の並び, nextCursor ] を返す
    def call(username:, status:, cursor:, viewer:)
      filter = status.nil? ? "all" : status
      raise ApiError.bad_request unless FILTERS.include?(filter)

      position = PageCursor.decode(cursor, t: :time, i: :id)
      owner = User.find_by(username: username) or raise ApiError.user_not_found

      PageCursor.paginate(rows(owner, viewer, filter, position)) do |last|
        { t: last.finished_at || last.created_at, i: last.id }
      end
    end

    private

    def rows(owner, viewer, filter, position)
      scope = BookshelfEntry.where(user_id: owner.id).visible_to(viewer)
      scope = scope.where(status: filter) unless filter == "all"
      scope = scope.where(AFTER_POSITION, position) if position
      scope.includes(:book).order(SORT_ORDER).limit(PageCursor::FETCH_SIZE).to_a
    end
  end
end
