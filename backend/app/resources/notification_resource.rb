# Notification（detailed-design.md 3.6）。dedupe_key や recipient_id は出さない。
# params は post_types（ページの中の、今も見られる投稿の id → 種類）
class NotificationResource
  include Alba::Resource

  transform_keys :lower_camel
  attributes :id
  attribute(:type) { |notification| notification.notification_type }
  one :actor, resource: UserSummaryResource
  attributes :subject_text
  # コメントの書き出しは、投稿を今も見られるときだけ出す（N-25）。渡し忘れたら失敗させる（fetch）
  attribute(:excerpt) do |notification|
    notification.excerpt if params.fetch(:post_types).key?(notification.post_id)
  end
  attributes :post_id, :comment_id, :group_id
  attribute(:is_article) { |notification| params.fetch(:post_types)[notification.post_id] == "article" }
  attributes :read_at, :created_at
end
