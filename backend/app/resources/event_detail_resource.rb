# EventDetail（投稿の詳細と、申し込み・取り消しの返事。detailed-design.md 3.4）。
# params は EventSummaryResource のものと participants_preview（参加者の User の並び）
class EventDetailResource < EventSummaryResource
  attribute(:participants_preview) { UserSummaryResource.new(params.fetch(:participants_preview)).to_h }
  # 開催者と参加者にだけ入れる。ほかの人への返事には、キーごと出さない（N-25）
  attributes :online_url, if: proc { |event| event.location_type == "online" && %w[host participating].include?(role_in(event)) }
end
