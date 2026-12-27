# EventParticipants（イベントの参加者。detailed-design.md 3.7）。EventParticipantList の結果を受ける。
# params は UserListItemResource の viewer・follow_status
class EventParticipantsResource
  include Alba::Resource

  transform_keys :lower_camel
  one :host, resource: UserListItemResource
  many :participants, resource: UserListItemResource
  attributes :waiting_count
  # 開催者にだけ入れる。ほかの人への返事には、キーごと出さない（N-25）
  attribute(:waiting, if: proc { |list| !list.waiting.nil? }) do |list|
    list.waiting.map.with_index(1) do |user, number|
      { number: number, user: UserListItemResource.new(user, params: params).to_h }
    end
  end
end
