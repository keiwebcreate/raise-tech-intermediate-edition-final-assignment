# TimelineItem（detailed-design.md 3.3）。渡すのは TimelineQuery::TimelineEntry。
# repostedBy・repostedAt は、リポストのときだけ入れる。params は PostResource にそのまま渡す
class TimelineItemResource
  include Alba::Resource

  transform_keys :lower_camel
  attributes :kind
  attribute(:post) { |entry| PostResource.new(entry.post, params: params).to_h }
  one :reposted_by, resource: UserSummaryResource, if: proc { |entry| entry.reposted_by }
  attributes :reposted_at, if: proc { |entry| entry.reposted_at }
end
