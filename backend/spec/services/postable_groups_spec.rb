require "rails_helper"

RSpec.describe "PostableGroups" do
  it "管理者も含む member だけを正規形と id の順で返す" do
    user = create(:user)
    own = create(:group, owner: user, name: "z")
    first = create(:group, :approval, name: "Ａ")
    second = create(:group, name: "a")
    [ first, second ].each { |group| create(:group_membership, group: group, user: user) }
    create(:group_membership, :pending, user: user)
    create(:group)

    expect(PostableGroups.call(user: user)).to eq([ first, second, own ])
  end
end
