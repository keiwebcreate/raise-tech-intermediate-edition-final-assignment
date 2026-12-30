# プロフィールの「記事」の一覧（article.md 4.9）。その人の、見てよい記事を新しい順に20件ずつ
class UserArticles
  # position は { t:, i: }（続きの目印の中身）か nil。[ 投稿の並び, nextCursor ] を返す
  def self.call(viewer:, author:, position:)
    scope = Post.visible_to(viewer).where(user_id: author.id, post_type: "article")
    scope = scope.older_than(position) if position
    rows = scope.includes(Post::CARD_ASSOCIATIONS).newest_first.limit(PageCursor::FETCH_SIZE).to_a

    PageCursor.paginate(rows) { |last| { t: last.created_at, i: last.id } }
  end
end
