require "rails_helper"

RSpec.describe "記事の一覧 group（#120）", type: :request, openapi: false do
  include_examples "記事カードの一覧（PR A）", :group
end

RSpec.describe "グループの API：投稿", type: :request do
  include GroupPostsHelpers
  include_examples "グループの中身を読む順番", "posts"

  it "普通の投稿とイベントを新しい順に20件ずつ返し、抜けた投稿者の投稿も残す" do
    create(:group_membership, group: private_group, user: reader)
    author = create(:user)
    membership = create(:group_membership, group: private_group, user: author)
    rows = 21.times.map do |i|
      create(:post, group: private_group, user: author, created_at: 1.day.ago.change(usec: i))
    end
    event = group_event(group: private_group, user: author)
    membership.destroy!
    create(:post, group: create(:group))
    create(:post)

    Prosopite.pause do
      get "/api/groups/#{private_group.id}/posts"
      expect(response).to have_http_status(:ok)
      first = response.parsed_body.fetch("items")
      expect(first.size).to eq(20)
      expect(first.first).to include("id" => event.post_id, "group" => group_option(private_group))
      expect(first.first).not_to have_key("kind")
      get "/api/groups/#{private_group.id}/posts", params: { cursor: response.parsed_body.fetch("nextCursor") }
      expect(response).to have_http_status(:ok)
      expect(first.map { |row| row["id"] } + response.parsed_body.fetch("items").map { |row| row["id"] })
        .to eq([ event.post_id, *rows.reverse.map(&:id) ])
      expect(response.parsed_body["nextCursor"]).to be_nil
    end
  end

  it "20件ちょうどなら次の目印はない", openapi: false do
    create(:group_membership, group: private_group, user: reader)
    create_list(:post, 20, group: private_group)
    get "/api/groups/#{private_group.id}/posts"
    expect(response).to have_http_status(:ok)
    expect(response.parsed_body.fetch("items").size).to eq(20)
    expect(response.parsed_body.fetch("nextCursor")).to be_nil
  end
end
