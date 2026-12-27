# いいねした人の一覧（like.md 4.3・7章）。新しくいいねした順に20件ずつ
class PostLikeList
  # position は { i: }（post_likes の id）か nil。[ 人の並び, nextCursor ] を返す
  def self.call(user:, post_id:, position:)
    post = Post.visible_to(user).find_by(id: post_id) or raise ApiError.post_not_found

    scope = PostLike.where(post_id: post.id)
    scope = scope.where(id: ...position[:i]) if position
    rows = scope.includes(:user).order(id: :desc).limit(PageCursor::FETCH_SIZE).to_a
    likes, next_cursor = PageCursor.paginate(rows) { |last| { i: last.id } }

    [ likes.map(&:user), next_cursor ]
  end
end
