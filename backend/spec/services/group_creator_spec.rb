require "rails_helper"

# グループを作る（GR-01。group.md 4.1）
RSpec.describe GroupCreator do
  let(:user) { create(:user) }
  let(:attributes) { { name: "読書会", description: "本の話", join_policy: "approval" } }

  it "グループと、管理者のメンバーの行を作る" do
    freeze_time do
      group = described_class.call(user: user, attributes: attributes)

      expect(group.reload).to have_attributes(owner_id: user.id, name: "読書会", description: "本の話",
                                              join_policy: "approval")
      expect(GroupMembership.where(group_id: group.id).pluck(:user_id, :status, :joined_at))
        .to eq([ [ user.id, "member", Time.current ] ])
    end
  end

  it "参加方法を送らなければ、初期値で作らずに断る" do
    expect { described_class.call(user: user, attributes: { name: "読書会" }) }
      .to raise_error(ActiveRecord::RecordInvalid)
    expect(Group.count).to eq(0)
  end

  it "入力の誤りでは何も残らない" do
    expect { described_class.call(user: user, attributes: attributes.merge(name: "")) }
      .to raise_error(ActiveRecord::RecordInvalid)

    expect([ Group.count, GroupMembership.count ]).to eq([ 0, 0 ])
  end

  it "メンバーの行が作れなければ、グループも残らない" do
    allow(GroupMembership).to receive(:create!).and_raise(ActiveRecord::StatementInvalid)

    expect { described_class.call(user: user, attributes: attributes) }.to raise_error(ActiveRecord::StatementInvalid)
    expect(Group.count).to eq(0)
  end
end
