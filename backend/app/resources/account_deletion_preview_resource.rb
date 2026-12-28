# AccountDeletionPreview（退会すると起きること。detailed-design.md 3.7）。AccountDeletionPreview::Result を受ける。
# ★オンラインの URL・会場・説明・申し込んだ人は入れない（N-25）
class AccountDeletionPreviewResource
  include Alba::Resource

  # 消えるグループ
  class GroupItem
    include Alba::Resource

    transform_keys :lower_camel
    attributes :id, :name
    attribute(:member_count) { |group| params.fetch(:group_stats).member_count(group.id) }
  end

  # 中止になるイベント
  class HostedEventItem
    include Alba::Resource

    transform_keys :lower_camel
    attributes :post_id, :title, :starts_at, :ends_at
    attribute(:participant_count) { |event| params.fetch(:event_stats).participant_count(event.id) }
    attribute(:waiting_count) { |event| params.fetch(:event_stats).waiting_count(event.id) }
  end

  # 取り消しになる申し込み
  class ApplicationItem
    include Alba::Resource

    transform_keys :lower_camel
    attributes :post_id, :title, :starts_at
    attribute(:my_role) { |event| params.fetch(:event_stats).my_status(event.id) }
  end

  transform_keys :lower_camel
  attribute(:groups) { |preview| GroupItem.new(preview.groups, params: { group_stats: preview.group_stats }).to_h }
  attribute(:hosted_events) do |preview|
    HostedEventItem.new(preview.hosted_events, params: { event_stats: preview.event_stats }).to_h
  end
  attribute(:applications) do |preview|
    ApplicationItem.new(preview.applications, params: { event_stats: preview.event_stats }).to_h
  end
end
