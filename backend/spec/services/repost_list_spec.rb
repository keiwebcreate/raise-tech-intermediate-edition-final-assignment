require "rails_helper"

RSpec.describe "RepostList（#112 受け渡し4）" do
  include GroupPostsHelpers
  include AccountDeletionHelpers
  let(:viewer) { create(:user) }
  let(:target) { create(:post) }

  it "行のidの新しい順で20件ずつ、日時や利用者idとは別に読む" do
    users = create_list(:user, 21)
    rows = users.reverse.each_with_index.map do |user, i|
      create(:repost, post: target, user: user, created_at: (i + 1).days.ago)
    end
    create(:repost)
    first, cursor = RepostList.call(user: viewer, post_id: target.id, position: nil)
    expect(first.map(&:id)).to eq(rows.reverse.first(20).map(&:user_id))
    expect(PageCursor.decode(cursor, i: :id)).to eq(i: rows[1].id)
    rest, last = RepostList.call(user: viewer, post_id: target.id, position: PageCursor.decode(cursor, i: :id))
    expect(rest.map(&:id)).to eq([ rows.first.user_id ])
    expect(last).to be_nil
  end

  it "リポストの行を読んだ直後に3人のうち1人が退会しても、残り2人を今の順で返す" do
    users = create_list(:user, 3)
    rows = users.map { |user| create(:repost, post: target, user: user) }
    viewer # フックの中で遅延評価しない
    hook = sql_hook(/\ASELECT `reposts`\.\* FROM `reposts`.*LIMIT/m, on: :finish) do
      User.where(id: users[1].id).delete_all
    end

    begin
      remaining, cursor = with_sql_hook(hook) { RepostList.call(user: viewer, post_id: target.id, position: nil) }
    ensure
      expect(hook.count).to eq(1)
    end

    expect(cursor).to be_nil
    expect(remaining.map(&:id)).to eq([ rows.last.user_id, rows.first.user_id ])
  end

  it "1ページ目の20件目の人が退会しても19人と消える前の行の目印を返し、続きで21人目を読める" do
    rows = create_list(:user, 21).map { |user| create(:repost, post: target, user: user) }.reverse
    anchor = rows[19]
    viewer
    hook = sql_hook(/\ASELECT `reposts`\.\* FROM `reposts`.*LIMIT/m, on: :finish) do
      User.where(id: anchor.user_id).delete_all
    end

    begin
      first, cursor = with_sql_hook(hook) { RepostList.call(user: viewer, post_id: target.id, position: nil) }
    ensure
      expect(hook.count).to eq(1)
    end

    expect(cursor).to eq(PageCursor.encode(i: anchor.id))
    position = PageCursor.decode(cursor, i: :id)
    expect(position).to eq(i: anchor.id)
    rest, last = RepostList.call(user: viewer, post_id: target.id, position: position)
    expect(rest.map(&:id)).to eq([ rows[20].user_id ])
    expect(last).to be_nil
    expect(first.map(&:id)).to eq(rows.first(19).map(&:user_id))
  end

  [ 0, 20 ].each do |size|
    it "#{size}件なら続きはない" do
      create_list(:repost, size, post: target)
      users, cursor = RepostList.call(user: viewer, post_id: target.id, position: nil)
      expect(users.size).to eq(size)
      expect(cursor).to be_nil
    end
  end

  it "ない投稿は404" do
    expect_api_error("POST_NOT_FOUND") { RepostList.call(user: viewer, post_id: 0, position: nil) }
  end

  %w[outside open approval].product(%w[author member stranger]).each do |place, role|
    it "#{place} × #{role} の見せる相手を守る" do
      group = create(:group, join_policy: place) unless place == "outside"
      post = create(:post, group: group)
      by = role == "author" ? post.user : viewer
      create(:group_membership, group: group, user: by) if group && role == "member"
      if place == "approval" && role == "stranger"
        expect_api_error("POST_NOT_FOUND") { RepostList.call(user: by, post_id: post.id, position: nil) }
      else
        users, cursor = RepostList.call(user: by, post_id: post.id, position: nil)
        expect([ users, cursor ]).to eq([ [], nil ])
      end
    end
  end
end
