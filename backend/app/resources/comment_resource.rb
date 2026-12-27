# Comment（detailed-design.md 3.6）。
# params は viewer（見ている人）・follow_status（FollowStatus）・stats（CommentStats）
class CommentResource
  include Alba::Resource

  transform_keys :lower_camel
  attributes :id, :post_id, :parent_comment_id, :root_comment_id
  # 返信先のコメントを書いた人（「返信先：@ユーザー名」）。投稿へのコメントは null
  attribute(:reply_to) do |comment|
    comment.parent_comment && UserSummaryResource.new(comment.parent_comment.user).to_h
  end
  attributes :content
  one :user, key: :author, resource: UserListItemResource
  attributes :created_at
  # 渡し忘れたら、黙って 0 を返さずに失敗させる（fetch）
  attribute(:like_count) { |comment| params.fetch(:stats).like_count(comment.id) }
  attribute(:liked) { |comment| params.fetch(:stats).liked?(comment.id) }
  # 直接の返信の数。「↩ 返信 N」
  attribute(:reply_count) { |comment| params.fetch(:stats).reply_count(comment.id) }
  # 一番上のコメントだけ：下に並ぶ返信すべての数。「返信を表示（N件）」。返信は 0
  attribute(:thread_reply_count) { |comment| params.fetch(:stats).thread_reply_count(comment.id) }
  attribute(:mine) { |comment| comment.user_id == params[:viewer].id }
  # 消せるのは書いた本人だけ（comment.md 2章）
  attribute(:can_delete) { |comment| comment.user_id == params[:viewer].id }
end
