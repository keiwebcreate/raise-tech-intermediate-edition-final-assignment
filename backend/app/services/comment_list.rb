# コメントと返信の一覧（comment.md 4.2・7章）。古い順に50件ずつ。
# position は { t:, i: }（続きの目印の中身）か nil。[ コメントの並び, nextCursor ] を返す
class CommentList
  # 投稿に直接付いたコメント
  def self.top(user:, post_id:, position:)
    post = Post.visible_to(user).find_by(id: post_id) or raise ApiError.post_not_found

    page(Comment.where(post_id: post.id, parent_comment_id: nil), position)
  end

  # 一番上のコメントの下に並ぶ返信すべて（返信の返信も同じ並び）。一番上でないコメントの id は 404
  def self.replies(user:, comment_id:, position:)
    root = Comment.visible_to(user).find_by(id: comment_id, parent_comment_id: nil)
    raise ApiError.comment_not_found unless root

    page(Comment.where(root_comment_id: root.id), position)
  end

  def self.page(scope, position)
    scope = scope.newer_than(position) if position
    rows = scope.includes(:user, parent_comment: :user).oldest_first.limit(Comment::PAGE_SIZE + 1).to_a

    PageCursor.paginate(rows, size: Comment::PAGE_SIZE) { |last| { t: last.created_at, i: last.id } }
  end
  private_class_method :page
end
