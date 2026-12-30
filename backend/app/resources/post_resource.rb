# Post（detailed-design.md 3.3）。項目は、その機能ができたものだけ返す。
# params は current_user・stats（PostStats）・event_stats（EventStats）
class PostResource
  include Alba::Resource

  transform_keys :lower_camel
  attributes :id
  attribute(:type) { |post| post.post_type }
  attributes :content
  one :user, key: :author, resource: UserSummaryResource
  attribute(:book) { |post| post.book && BookResource.new(post.book).to_h }
  # 並び順。url は期限付き（作るだけで、S3 は呼ばない）
  attribute(:media) do |post|
    post.media.map { |medium| { type: medium.media_type, key: medium.s3_key, url: MediaStorage.url(medium.s3_key) } }
  end
  attribute(:event) { |post| post.event && EventSummaryResource.new(post.event, params: params).to_h }
  # 記事のカード。ほかの投稿では article_card を読まない（1件だけ返すときに、SQL を増やさない）
  attribute(:article) { |post| ArticleCardResource.new(post.article_card).to_h if post.article? && post.article_card }
  # グループの外の投稿は null
  attribute(:group) { |post| post.group && GroupOptionResource.new(post.group).to_h }
  attributes :created_at, :edited_at
  attribute(:mine) { |post| post.user_id == params[:current_user].id }
  attribute(:can_delete) { |post| post.deletable_by?(params[:current_user]) }
  # 渡し忘れたら、黙って 0 を返さずに失敗させる（fetch）
  attribute(:like_count) { |post| params.fetch(:stats).like_count(post.id) }
  attribute(:liked) { |post| params.fetch(:stats).liked?(post.id) }
  attribute(:comment_count) { |post| params.fetch(:stats).comment_count(post.id) }
  attribute(:repost_count) { |post| params.fetch(:stats).repost_count(post.id) }
  attribute(:reposted) { |post| params.fetch(:stats).reposted?(post.id) }
  attribute(:can_repost) { |post| post.repostable? }
end
