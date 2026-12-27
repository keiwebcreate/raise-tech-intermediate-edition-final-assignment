require "rails_helper"

# メンバーの一覧（group.md 4.3・7章）。管理者を一番上に、あとは参加した順
RSpec.describe GroupMemberList do
  let(:owner) { create(:user) }
  let(:group) { create(:group, :approval, owner: owner) }

  def member(joined_at: Time.current, created_at: Time.current)
    create(:group_membership, group: group, joined_at: joined_at, created_at: created_at).user
  end

  def list(user: owner, cursor: nil)
    described_class.call(user: user, group_id: group.id, cursor: cursor)
  end

  def user_ids(**)
    list(**).first.map(&:user_id)
  end

  def expect_code(code, &block)
    expect(&block).to raise_error(ApiError) { |error| expect(error.code).to eq(code) }
  end

  it "管理者が一番上で、承認された順（申請した順ではない）" do
    group
    late = member(joined_at: 1.hour.from_now, created_at: 2.days.ago)
    early = member(joined_at: 1.minute.from_now, created_at: 1.day.ago)

    expect(user_ids).to eq([ owner.id, early.id, late.id ])
  end

  it "承認待ちの人と、ほかのグループのメンバーは出ない" do
    group
    create(:group_membership, :pending, group: group)
    create(:group, owner: owner)

    expect(user_ids).to eq([ owner.id ])
  end

  it "同じ日時がページの境目をまたいでも、抜けも重なりもない" do
    group
    at = 1.minute.from_now.change(usec: 123_456)
    members = Array.new(24) { member(joined_at: at) }

    first, cursor = list
    second, last_cursor = list(cursor: cursor)

    expect(first.size).to eq(20)
    expect((first + second).map(&:user_id)).to eq([ owner.id, *members.map(&:id) ])
    expect(last_cursor).to be_nil
  end

  # ロックの外で読み直すと、その間にグループが消えたときに 500 になる
  it "グループを読むのは1回だけで、各行にはその Group が入る" do
    group
    member

    queries = []
    listener = ->(_name, _start, _finish, _id, payload) { queries << payload[:sql] unless payload[:cached] }
    rows = ActiveSupport::Notifications.subscribed(listener, "sql.active_record") { list.first }

    expect(queries.grep(/FROM `groups`/).size).to eq(1)
    expect(rows.map { |row| row.association(:group).loaded? }).to eq([ true, true ])
    expect(rows.map { |row| row.group.owner_id }).to eq([ owner.id, owner.id ])
  end

  it "承認制では、関係ない人と承認待ちの人は 409" do
    applicant = create(:group_membership, :pending, group: group).user

    [ create(:user), applicant ].each do |user|
      expect_code("GROUP_MEMBERS_ONLY") { list(user: user) }
    end
  end

  it "確かめる順は、目印（400）→ グループ（404）→ メンバーか（409）" do
    stranger = create(:user)

    expect_code("BAD_REQUEST") { described_class.call(user: stranger, group_id: 0, cursor: "xxx") }
    expect_code("GROUP_NOT_FOUND") { described_class.call(user: stranger, group_id: 0, cursor: nil) }
    expect_code("BAD_REQUEST") { list(user: stranger, cursor: "xxx") }
  end
end
