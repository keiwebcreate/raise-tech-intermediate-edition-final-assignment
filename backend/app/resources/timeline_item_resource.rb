# TimelineItem（detailed-design.md 3.3）。今は投稿だけ（repostedBy・repostedAt はリポストを作るときに足す）。
# params は PostResource にそのまま渡す
class TimelineItemResource
  include Alba::Resource

  transform_keys :lower_camel
  attribute(:kind) { "post" }
  attribute(:post) { |post| PostResource.new(post, params: params).to_h }
end
