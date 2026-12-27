# コメントにいいねした人の一覧（like.md 4.3・7章）。新しくいいねした順に20件ずつ
class CommentLikeList
  # position は { i: }（comment_likes の id）か nil。[ 人の並び, nextCursor ] を返す
  def self.call(user:, comment_id:, position:)
    comment = Comment.visible_to(user).find_by(id: comment_id) or raise ApiError.comment_not_found

    scope = CommentLike.where(comment_id: comment.id)
    scope = scope.where(id: ...position[:i]) if position
    rows = scope.includes(:user).order(id: :desc).limit(PageCursor::FETCH_SIZE).to_a
    likes, next_cursor = PageCursor.paginate(rows) { |last| { i: last.id } }

    [ likes.map(&:user), next_cursor ]
  end
end
