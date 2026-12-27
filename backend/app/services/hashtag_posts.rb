# ハッシュタグの投稿一覧（hashtag.md 4.2・7章）。見てよい投稿を新しい順に20件ずつ。
# ないハッシュタグも空の一覧にする（あるかどうかを漏らさない）
class HashtagPosts
  # name は URL の言葉、position は { t:, i: }（続きの目印の中身）か nil。[ 投稿の並び, nextCursor ] を返す
  def self.call(user:, name:, position:)
    tag_id = Hashtag.where(name: HashtagText.query(name)).pick(:id) # なければ nil（0件になる）
    scope = Post.visible_to(user).where(id: PostHashtag.where(hashtag_id: tag_id).select(:post_id))
    scope = scope.older_than(position) if position
    rows = scope.includes(:user, :book, :media, :event).newest_first.limit(PageCursor::FETCH_SIZE).to_a

    PageCursor.paginate(rows) { |last| { t: last.created_at, i: last.id } }
  end
end
