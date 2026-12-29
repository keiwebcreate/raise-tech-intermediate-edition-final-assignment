# リポストした人の一覧（repost.md 4.3・7章）。新しくリポストした順に20件ずつ
class RepostList
  # position は { i: }（reposts の id）か nil。[ 人の並び, nextCursor ] を返す
  def self.call(user:, post_id:, position:)
    post = Post.visible_to(user).find_by(id: post_id) or raise ApiError.post_not_found

    scope = Repost.where(post_id: post.id)
    scope = scope.where(id: ...position[:i]) if position
    rows = scope.includes(:user).order(id: :desc).limit(PageCursor::FETCH_SIZE).to_a
    reposts, next_cursor = PageCursor.paginate(rows) { |last| { i: last.id } }

    # リポストと人は別の SQL で読むので、間に退会した人は nil になる。目印は、捨てる前の行から作ってある
    [ reposts.filter_map(&:user), next_cursor ]
  end
end
