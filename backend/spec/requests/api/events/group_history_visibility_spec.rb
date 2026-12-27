require "rails_helper"

RSpec.describe "自分の過去のイベントのグループ公開範囲", type: :request, openapi: false do
  include GroupPostsHelpers

  it "退会で申し込みが残った終了・中止イベントも非公開なら出さず、外のイベントは残す" do
    user = create(:user)
    group = create(:group, :approval)
    create(:group_membership, group: group, user: user)
    ended = group_event(group: group, title: "秘密の終了イベント", starts_at: 2.days.ago, ends_at: 1.day.ago)
    canceled = group_event(group: group, title: "秘密の中止イベント", canceled_at: Time.current)
    outside = create(:event, :ended)
    [ ended, canceled, outside ].each { |event| create(:event_participation, event: event, user: user) }
    GroupMembershipService.leave(group_id: group.id, user: user)
    expect(EventParticipation.where(user: user).count).to eq(3)
    sign_in(user)

    get "/api/events", params: { tab: "past" }

    expect(response).to have_http_status(:ok)
    expect(response.parsed_body.fetch("items").map { |item| item.fetch("id") }).to eq([ outside.post_id ])
    expect(response.body).not_to include("秘密の終了イベント", "秘密の中止イベント")
  end
end
