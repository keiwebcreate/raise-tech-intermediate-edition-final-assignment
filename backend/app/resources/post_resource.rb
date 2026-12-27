# Post（detailed-design.md 3.3）。項目は、その機能ができたものだけ返す。params は current_user と stats（PostStats）
class PostResource
  include Alba::Resource

  transform_keys :lower_camel
  attributes :id
  attribute(:type) { |post| post.post_type }
  attributes :content
  one :user, key: :author, resource: UserSummaryResource
  attribute(:book) { |post| post.book && BookResource.new(post.book).to_h }
  attributes :created_at, :edited_at
  attribute(:mine) { |post| post.user_id == params[:current_user].id }
  # グループの管理者の削除は、グループを作るときに足す
  attribute(:can_delete) { |post| post.user_id == params[:current_user].id }
  # 渡し忘れたら、黙って 0 を返さずに失敗させる（fetch）
  attribute(:like_count) { |post| params.fetch(:stats).like_count(post.id) }
  attribute(:liked) { |post| params.fetch(:stats).liked?(post.id) }
  attribute(:comment_count) { |post| params.fetch(:stats).comment_count(post.id) }
end
