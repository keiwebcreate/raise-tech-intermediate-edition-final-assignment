require "rails_helper"

RSpec.describe "グループの API：イベント", type: :request do
  include GroupPostsHelpers
  include_examples "グループの中身を読む順番", "events"

  it "これからは開始順、そのあとに終了・中止を開始の逆順。普通の投稿と URL は返さない" do
    create(:group_membership, group: private_group, user: reader)
    author = create(:user)
    membership = create(:group_membership, group: private_group, user: author)
    ended = group_event(group: private_group, user: author, starts_at: 2.days.ago, ends_at: 1.day.ago)
    later = group_event(group: private_group, user: author, location_type: "online", venue: nil,
                        online_url: "https://example.com/hidden-room", starts_at: 5.days.from_now)
    soon = group_event(group: private_group, user: author, starts_at: 1.day.from_now)
    canceled = group_event(group: private_group, user: author, canceled_at: Time.current, starts_at: 6.days.from_now)
    membership.destroy!
    create(:post, group: private_group)
    group_event(group: create(:group))

    get "/api/groups/#{private_group.id}/events"

    expect(response).to have_http_status(:ok)
    expect(response.parsed_body.fetch("items").map { |row| row["id"] })
      .to eq([ soon, later, canceled, ended ].map(&:post_id))
    expect(response.body).not_to include("onlineUrl", "hidden-room")
    expect(response.parsed_body.fetch("items").map { |row| row.fetch("group") }).to all(eq(group_option(private_group)))
  end

  it "これからと終了の境目をまたいで20件ずつ、抜けも重複もない", openapi: false do
    create(:group_membership, group: private_group, user: reader)
    upcoming = 19.times.map { |i| group_event(group: private_group, starts_at: (i + 1).days.from_now) }
    past = 3.times.map { |i| group_event(group: private_group, starts_at: (i + 1).days.ago, ends_at: 1.hour.ago) }
    Prosopite.pause do
      get "/api/groups/#{private_group.id}/events"
      expect(response).to have_http_status(:ok)
      first = response.parsed_body.fetch("items").map { |row| row["id"] }
      expect(first.size).to eq(20)
      get "/api/groups/#{private_group.id}/events", params: { cursor: response.parsed_body.fetch("nextCursor") }
      expect(response).to have_http_status(:ok)
      expect(first + response.parsed_body.fetch("items").map { |row| row["id"] })
        .to eq((upcoming + past).map(&:post_id))
      expect(response.parsed_body.fetch("nextCursor")).to be_nil
    end
  end

  it "20件ちょうどなら次の目印はない", openapi: false do
    create(:group_membership, group: private_group, user: reader)
    20.times { group_event(group: private_group) }
    get "/api/groups/#{private_group.id}/events"
    expect(response).to have_http_status(:ok)
    expect(response.parsed_body.fetch("items").size).to eq(20)
    expect(response.parsed_body.fetch("nextCursor")).to be_nil
  end
end
