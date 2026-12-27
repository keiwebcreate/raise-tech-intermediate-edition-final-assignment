require "rails_helper"

# グループのメンバー数と、見ている人の立場をまとめて読む
RSpec.describe GroupStats do
  let(:viewer) { create(:user) }

  def stats(*groups)
    described_class.for(viewer: viewer, group_ids: groups.map(&:id))
  end

  it "メンバー数は管理者を含み、承認待ちは数えない。グループごとに分ける" do
    first, second = create_list(:group, 2, :approval)
    create_list(:group_membership, 2, group: first)
    create(:group_membership, :pending, group: first)

    result = stats(first, second)

    expect([ result.member_count(first.id), result.member_count(second.id) ]).to eq([ 3, 1 ])
  end

  it "立場は owner・member・pending・どれでもない（nil）。ほかの人の行は見ない" do
    owned = create(:group, owner: viewer)
    joined, requested, other = create_list(:group, 3, :approval)
    create(:group_membership, group: joined, user: viewer)
    create(:group_membership, :pending, group: requested, user: viewer)
    create(:group_membership, group: other)

    result = stats(owned, joined, requested, other)

    expect([ owned, joined, requested, other ].map { |group| result.my_status(group) })
      .to eq([ "owner", "member", "pending", nil ])
  end

  it "グループがなければ SQL を送らない" do
    expect(GroupMembership).not_to receive(:where)

    described_class.for(viewer: viewer, group_ids: [])
  end
end
