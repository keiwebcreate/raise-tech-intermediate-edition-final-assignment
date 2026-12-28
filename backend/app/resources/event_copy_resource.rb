# EventCopy（イベントの複製の元。detailed-design.md 3.7）。EventCopy::Result を受ける。開催者本人にだけ返す。
# 日時・画像・参加者は入れない。EventSummaryResource は継がない（onlineUrl を出す決まりが違う）
class EventCopyResource
  include Alba::Resource

  transform_keys :lower_camel
  attribute(:title) { |copy| copy.post.event.title }
  attribute(:content) { |copy| copy.post.content }
  attribute(:location_type) { |copy| copy.post.event.location_type }
  # 使わないほうは、保存するときに消してある（EventInput）
  attribute(:venue) { |copy| copy.post.event.venue }
  attribute(:online_url) { |copy| copy.post.event.online_url }
  attribute(:capacity) { |copy| copy.post.event.capacity }
  attribute(:book) { |copy| copy.post.book && BookResource.new(copy.post.book).to_h }
  # 退会したあとも入れる（グループの名前は、だれでも検索で見られる）
  attribute(:group) { |copy| copy.post.group && GroupOptionResource.new(copy.post.group).to_h }
  attributes :group_postable
end
