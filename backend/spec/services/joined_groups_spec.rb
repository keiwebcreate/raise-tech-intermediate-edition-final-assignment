require "rails_helper"

# 「参加中」の一覧（group.md 4.2）。メンバーのグループ → 承認待ちのグループ、の2つの区切り
RSpec.describe JoinedGroups do
  let(:user) { create(:user) }
  let(:owner) { create(:user) }

  def join(joined_at:)
    create(:group, owner: owner).tap do |group|
      create(:group_membership, group: group, user: user, joined_at: joined_at)
    end
  end

  def request
    create(:group, :approval, owner: owner).tap do |group|
      create(:group_membership, :pending, group: group, user: user)
    end
  end

  # 続きを最後まで読んで、グループの id の並びを返す
  def all_pages
    pages = []
    cursor = nil
    loop do
      groups, cursor = described_class.call(user: user, cursor: cursor)
      pages << groups.map(&:id)
      break if cursor.nil?
    end
    pages
  end

  it "参加した新しい順のあとに、承認待ちを新しく申請した順で返す" do
    old = join(joined_at: 2.days.ago)
    first_request = request
    recent = join(joined_at: 1.hour.ago)
    second_request = request
    own = create(:group, owner: user)

    groups, cursor = described_class.call(user: user, cursor: nil)

    expect(groups.map(&:id)).to eq([ own, recent, old, second_request, first_request ].map(&:id))
    expect(cursor).to be_nil
  end

  it "ほかの人の行と、関係ないグループは混ざらない" do
    create(:group, :approval, owner: owner).tap { |group| create(:group_membership, :pending, group: group) }
    create(:group, owner: owner)

    expect(described_class.call(user: user, cursor: nil)).to eq([ [], nil ])
  end

  # 2つの区切りの境目が、20件目の前・ちょうど・後ろ
  [ 19, 20, 21 ].each do |members|
    it "メンバー#{members}件のあとに承認待ちがあっても、抜けも重なりもない" do
      joined_at = 1.day.ago.change(usec: 123_456)
      joined = Array.new(members) { join(joined_at: joined_at) }
      pending = Array.new(25) { request }

      pages = all_pages

      expect(pages.flatten).to eq((joined.reverse + pending.reverse).map(&:id))
      expect(pages.map(&:size)).to eq([ 20, 20, members + 25 - 40 ])
    end
  end

  it "メンバーだけで20件ちょうどなら、続きはない" do
    20.times { join(joined_at: 1.day.ago) }

    expect(all_pages.map(&:size)).to eq([ 20 ])
  end

  it "読めない目印と、知らない区切りは 400" do
    [ "xxx", PageCursor.encode(s: 3, i: 1), PageCursor.encode(s: 1, i: 1), PageCursor.encode(i: 1) ].each do |cursor|
      expect { described_class.call(user: user, cursor: cursor) }
        .to raise_error(ApiError) { |error| expect(error.code).to eq("BAD_REQUEST") }
    end
  end
end
