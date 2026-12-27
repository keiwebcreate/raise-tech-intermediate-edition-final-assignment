# フォロー・フォロワーの一覧（profile.md 4.5）。新しくフォローした順に20件ずつ
class FollowList
  # list ごとの [ 持ち主が入っている列, 一覧に出す人 ]
  COLUMNS = { following: %i[follower_id following], followers: %i[following_id follower] }.freeze

  # position は { i: }（follows の id）か nil。[ 人の並び, nextCursor ] を返す
  def self.call(owner:, list:, position:)
    owner_column, person = COLUMNS.fetch(list)
    scope = Follow.where(owner_column => owner.id)
    scope = scope.where(id: ...position[:i]) if position
    rows = scope.includes(person).order(id: :desc).limit(PageCursor::FETCH_SIZE).to_a
    follows, next_cursor = PageCursor.paginate(rows) { |last| { i: last.id } }

    [ follows.map(&person), next_cursor ]
  end
end
