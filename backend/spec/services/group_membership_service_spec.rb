require "rails_helper"

RSpec.describe GroupMembershipService, "通知（②）" do
  include EventNotificationHelpers
  before { event_notification_fixture }

  it "#14 は承認待ちになったときだけ管理者へ届き、再申請で増やさず、取り下げ後は新しく届く" do
    @group.update!(join_policy: "approval")
    described_class.join(group_id: @group.id, user: @people[0])
    expected = group_notice("group_join_requested", @host, actor: @people[0])
    expect_notices(expected)
    expect { described_class.join(group_id: @group.id, user: @people[0]) }.not_to change(Notification, :count)
    described_class.leave(group_id: @group.id, user: @people[0])
    expect_notices(expected)
    described_class.join(group_id: @group.id, user: @people[0])
    expect_notices(expected, expected)
  end

  it "誰でも入れるグループの参加は通知しない" do
    described_class.join(group_id: @group.id, user: @people[0])
    expect(GroupMembership.where(group: @group, user: @people[0]).sole.status).to eq("member")
    expect_notices
  end

  it "#15 は承認した人だけへ届き、メンバーをもう一度承認しても増えない" do
    @group.update!(join_policy: "approval")
    @people.first(2).each { |user| create(:group_membership, :pending, group: @group, user: user) }
    described_class.approve(owner: @host, group_id: @group.id, username: @people[0].username)
    expect_notices(group_notice("group_join_approved", @people[0]))
    expect do
      described_class.approve(owner: @host, group_id: @group.id, username: @people[0].username)
    end.not_to change(Notification, :count)
  end

  it "申請のお断りは通知しない" do
    @group.update!(join_policy: "approval")
    create(:group_membership, :pending, group: @group, user: @people[0])
    described_class.reject(owner: @host, group_id: @group.id, username: @people[0].username)
    expect(GroupMembership.where(group: @group, user: @people[0])).to be_empty
    expect_notices
  end

  %w[leave remove].each do |operation|
    it "#{operation} は参加だったイベントだけ #8 を開催者へ届け、管理者自身の開催でも届く" do
      @group.update!(join_policy: "approval")
      @people.first(3).each { |user| create(:group_membership, group: @group, user: user) }
      seat(@people[0])
      seat(@people[1], status: "waiting")
      waiting_event = group_event(group: @group, user: @people[2], title: "待ちだけのイベント")
      seat(@people[0], event: waiting_event, status: "waiting")
      if operation == "leave"
        described_class.leave(group_id: @group.id, user: @people[0])
      else
        described_class.remove(owner: @host, group_id: @group.id, username: @people[0].username)
      end
      expect_notices(event_notice("event_participation_canceled", @host, actor: @people[0]),
                     event_notice("event_promoted", @people[1]))
      expect(EventParticipation.where(user: @people[0])).to be_empty
      expect(GroupMembership.where(group: @group, user: @people[0])).to be_empty
    end

    it "open の #{operation} は申し込みを残し、通知しない" do
      create(:group_membership, group: @group, user: @people[0])
      row = seat(@people[0])
      if operation == "leave"
        described_class.leave(group_id: @group.id, user: @people[0])
      else
        described_class.remove(owner: @host, group_id: @group.id, username: @people[0].username)
      end
      expect(EventParticipation.exists?(row.id)).to be(true)
      expect_notices
    end
  end
end

# 参加・申請・退会・取り下げ・承認・お断り（GR-04〜GR-06。group.md 4.4〜4.6・7章）
RSpec.describe GroupMembershipService do
  let(:owner) { create(:user) }
  let(:user) { create(:user, username: "taro") }

  def membership_of(group, member = user)
    GroupMembership.find_by(group_id: group.id, user_id: member.id)
  end

  def expect_code(code, &block)
    expect(&block).to raise_error(ApiError) { |error| expect(error.code).to eq(code) }
  end

  describe ".join" do
    it "誰でも入れるグループは、すぐメンバーになる" do
      group = create(:group, owner: owner)

      freeze_time do
        expect(described_class.join(group_id: group.id, user: user)).to eq("member")
        expect(membership_of(group)).to have_attributes(status: "member", joined_at: Time.current)
      end
    end

    it "承認制のグループは、承認待ちになる" do
      group = create(:group, :approval, owner: owner)

      expect(described_class.join(group_id: group.id, user: user)).to eq("pending")
      expect(membership_of(group)).to have_attributes(status: "pending", joined_at: nil)
    end

    it "2回目は何もせず nil を返し、日時も変わらない" do
      group = create(:group, owner: owner)
      described_class.join(group_id: group.id, user: user)
      joined_at = membership_of(group).joined_at

      travel 1.day do
        expect(described_class.join(group_id: group.id, user: user)).to be_nil
      end
      expect(membership_of(group).joined_at).to eq(joined_at)
    end

    it "承認待ちの人がもう一度呼んでも、承認待ちのまま" do
      group = create(:group, :approval, owner: owner)
      described_class.join(group_id: group.id, user: user)

      expect(described_class.join(group_id: group.id, user: user)).to be_nil
      expect(membership_of(group).status).to eq("pending")
    end

    it "管理者が呼んでも何も変わらない" do
      group = create(:group, :approval, owner: owner)

      expect(described_class.join(group_id: group.id, user: owner)).to be_nil
      expect(GroupMembership.where(group_id: group.id).pluck(:status)).to eq([ "member" ])
    end

    it "ないグループは 404" do
      expect_code("GROUP_NOT_FOUND") { described_class.join(group_id: 0, user: user) }
    end
  end

  describe ".leave" do
    let(:group) { create(:group, owner: owner) }

    it "退会すると行が消え、入り直すと参加した日時が新しくなる" do
      create(:group_membership, group: group, user: user, joined_at: 1.week.ago)

      described_class.leave(group_id: group.id, user: user)
      expect(membership_of(group)).to be_nil

      freeze_time do
        described_class.join(group_id: group.id, user: user)
        expect(membership_of(group).joined_at).to eq(Time.current)
      end
    end

    it "承認待ちなら、申請の取り下げになる" do
      create(:group_membership, :pending, group: group, user: user)

      described_class.leave(group_id: group.id, user: user)

      expect(membership_of(group)).to be_nil
    end

    it "メンバーでも承認待ちでもない人は、何もしない" do
      expect(described_class.leave(group_id: group.id, user: user)).to be_nil
    end

    it "ほかの人とほかのグループの行は消えない" do
      other = create(:group)
      create(:group_membership, group: group, user: user)
      create(:group_membership, group: other, user: user)

      expect { described_class.leave(group_id: group.id, user: user) }.to change(GroupMembership, :count).by(-1)
      expect(membership_of(other)).to be_present
    end

    it "管理者は退会できない" do
      group

      expect_code("OWNER_CANNOT_LEAVE") { described_class.leave(group_id: group.id, user: owner) }
      expect(membership_of(group, owner)).to be_present
    end

    it "ないグループは 404" do
      expect_code("GROUP_NOT_FOUND") { described_class.leave(group_id: 0, user: user) }
    end
  end

  describe ".approve" do
    let(:group) { create(:group, :approval, owner: owner) }

    def approve(by: owner, username: "taro")
      described_class.approve(owner: by, group_id: group.id, username: username)
    end

    it "承認待ちの人をメンバーにする。申請した日時は変わらない" do
      requested = create(:group_membership, :pending, group: group, user: user, created_at: 2.days.ago)

      freeze_time do
        membership, approved = approve

        expect(approved).to be(true)
        expect(membership.user).to eq(user)
        expect(membership_of(group)).to have_attributes(status: "member", joined_at: Time.current,
                                                       created_at: requested.reload.created_at)
      end
    end

    it "大文字のユーザー名でも同じ人" do
      create(:group_membership, :pending, group: group, user: user)

      expect(approve(username: "TARO").last).to be(true)
    end

    it "もうメンバーなら、何も変えずに返す" do
      create(:group_membership, group: group, user: user, joined_at: 1.day.ago)
      joined_at = membership_of(group).joined_at

      membership, approved = approve

      expect(approved).to be(false)
      expect(membership.joined_at).to eq(joined_at)
    end

    it "申請していない人・いない人は 404" do
      user

      expect_code("JOIN_REQUEST_NOT_FOUND") { approve }
      expect_code("JOIN_REQUEST_NOT_FOUND") { approve(username: "nobody") }
    end

    it "管理者でない人（メンバーでも）は 404 で、行は変わらない" do
      create(:group_membership, :pending, group: group, user: user)
      member = create(:group_membership, group: group).user

      expect_code("GROUP_NOT_FOUND") { approve(by: member) }
      expect(membership_of(group).status).to eq("pending")
    end

    it "ないグループは 404" do
      expect_code("GROUP_NOT_FOUND") { described_class.approve(owner: owner, group_id: 0, username: "taro") }
    end
  end

  describe ".reject" do
    let(:group) { create(:group, :approval, owner: owner) }

    def reject(by: owner, username: "taro")
      described_class.reject(owner: by, group_id: group.id, username: username)
    end

    it "承認待ちの行を消し、もう一度申請できる" do
      create(:group_membership, :pending, group: group, user: user)

      reject

      expect(membership_of(group)).to be_nil
      expect(described_class.join(group_id: group.id, user: user)).to eq("pending")
    end

    it "メンバーの行は消えず 404" do
      create(:group_membership, group: group, user: user)

      expect_code("JOIN_REQUEST_NOT_FOUND") { reject }
      expect(membership_of(group)).to be_present
    end

    it "申請していない人・いない人は 404" do
      user

      expect_code("JOIN_REQUEST_NOT_FOUND") { reject }
      expect_code("JOIN_REQUEST_NOT_FOUND") { reject(username: "nobody") }
    end

    it "管理者でない人は 404 で、行は変わらない" do
      create(:group_membership, :pending, group: group, user: user)
      stranger = create(:user)

      expect_code("GROUP_NOT_FOUND") { reject(by: stranger) }
      expect(membership_of(group)).to be_present
    end
  end
end

RSpec.describe GroupMembershipService, "退会時のイベント取り消し" do
  include GroupPostsHelpers
  let(:user) { create(:user) }
  let(:group) { create(:group, :approval) }
  before { create(:group_membership, group: group, user: user) }

  it "参加と待ちは消え、開催中も消えるが、終了・中止・外・別グループ・本人の開催は残る" do
    active = group_event(group: group)
    waiting_event = group_event(group: group)
    ongoing = group_event(group: group, starts_at: 1.hour.ago, ends_at: 1.hour.from_now, deadline_at: 2.hours.ago)
    ended = group_event(group: group, starts_at: 2.hours.ago, ends_at: Time.current)
    canceled = group_event(group: group, canceled_at: Time.current)
    outside = create(:event)
    another = group_event(group: create(:group, :approval))
    hosted = group_event(group: group, user: user)
    [ active, ongoing, ended, canceled, outside, another ].each { |event| create(:event_participation, event: event, user: user) }
    create(:event_participation, :waiting, event: waiting_event, user: user)
    other = create(:event_participation, event: active)

    expect(described_class.leave(group_id: group.id, user: user)).to be_nil

    expect(GroupMembership.where(group: group, user: user)).to be_empty
    expect(EventParticipation.where(user: user).pluck(:event_id)).to match_array([ ended, canceled, outside, another ].map(&:id))
    expect(Event.exists?(hosted.id)).to be(true)
    expect(Post.exists?(hosted.post_id)).to be(true)
    expect(EventParticipation.exists?(other.id)).to be(true)
  end

  [ -1, 0, 1 ].each do |seconds|
    it "締め切りまで#{seconds}秒：参加者の退会では締め切り前だけ先頭を繰り上げる" do
      freeze_time do
        event = group_event(group: group, capacity: 2, deadline_at: Time.current + seconds)
        create(:event_participation, event: event, user: user)
        create(:event_participation, event: event)
        first = create(:event_participation, :waiting, event: event, created_at: 2.minutes.ago)
        last = create(:event_participation, :waiting, event: event, created_at: 1.minute.ago)
        described_class.leave(group_id: group.id, user: user)
        expect(EventParticipation.where(event: event, user: user)).to be_empty
        expect(first.reload.status).to eq(seconds.positive? ? "participating" : "waiting")
        expect(last.reload.status).to eq("waiting")
      end
    end
  end

  it "キャンセル待ちだった人の退会は、ほかの参加と待ちの状態を変えない" do
    event = group_event(group: group)
    seated = create_list(:event_participation, 2, event: event)
    create(:event_participation, :waiting, event: event, user: user)
    waiting = create(:event_participation, :waiting, event: event)
    described_class.leave(group_id: group.id, user: user)
    expect(EventParticipation.where(event: event).pluck(:id, :status))
      .to match_array([ *seated.map { |row| [ row.id, "participating" ] }, [ waiting.id, "waiting" ] ])
  end

  it "誰でも入れるグループの退会は申し込みを残し withdraw_all を呼ばない" do
    group.update!(join_policy: "open")
    event = group_event(group: group)
    participation = create(:event_participation, event: event, user: user)
    queries = recorded_sql { described_class.leave(group_id: group.id, user: user) }
    expect(queries.grep(/`events`|`event_participations`/)).to be_empty
    expect(participation.reload.status).to eq("participating")
    expect(GroupMembership.where(group: group, user: user)).to be_empty
  end

  it "承認待ちの取り下げは withdraw_all を呼ばない" do
    GroupMembership.find_by!(group: group, user: user).update!(status: "pending", joined_at: nil)
    queries = recorded_sql { described_class.leave(group_id: group.id, user: user) }
    expect(queries.grep(/`events`|`event_participations`/)).to be_empty
    expect(GroupMembership.where(group: group, user: user)).to be_empty
  end

  it "途中の繰り上げが失敗したら、先の取り消しも退会も戻る" do
    events = 2.times.map { group_event(group: group) }
    rows = events.map { |event| create(:event_participation, event: event, user: user) }
    calls = 0
    allow(EventParticipationService).to receive(:promote!).and_wrap_original do |original, event|
      calls += 1
      raise "繰り上げ失敗" if calls == 2
      original.call(event)
    end

    expect { described_class.leave(group_id: group.id, user: user) }.to raise_error(RuntimeError, "繰り上げ失敗")
    expect(GroupMembership.where(group: group, user: user).count).to eq(1)
    expect(EventParticipation.where(id: rows.map(&:id)).count).to eq(2)
  end
end

# メンバーを外す（GR-08。group.md 4.8・7.3）
RSpec.describe GroupMembershipService, "メンバーを外す（.remove）" do
  include GroupPostsHelpers
  let(:owner) { create(:user, username: "owner") }
  let(:user) { create(:user, username: "taro") }
  let(:group) { create(:group, :approval, owner: owner) }

  def remove(username = "taro", by: owner, group_id: group.id)
    described_class.remove(owner: by, group_id: group_id, username: username)
  end

  def join_group(member = user, target = group)
    create(:group_membership, group: target, user: member)
  end

  def rows_of(member = user)
    GroupMembership.where(group_id: group.id, user_id: member.id)
  end

  describe "承認制" do
    it "行と、まだ終わっていないイベントの申し込みを消して繰り上げる。投稿・コメント・開いたイベントは残る" do
      freeze_time do
        join_group
        event = group_event(group: group, capacity: 2)
        create(:event_participation, event: event, user: user)
        create(:event_participation, event: event)
        waiting = create(:event_participation, :waiting, event: event)
        ongoing = group_event(group: group, starts_at: 1.hour.ago, ends_at: 1.hour.from_now, deadline_at: 2.hours.ago)
        waiting_event = group_event(group: group)
        ended = group_event(group: group, starts_at: 2.hours.ago, ends_at: Time.current)
        canceled = group_event(group: group, canceled_at: Time.current)
        outside = create(:event)
        another = group_event(group: create(:group, :approval))
        [ ongoing, ended, canceled, outside, another ].each { |row| create(:event_participation, event: row, user: user) }
        create(:event_participation, :waiting, event: waiting_event, user: user)
        post = create(:post, group: group, user: user)
        comment = create(:comment, post: post, user: user)
        hosted = group_event(group: group, user: user)
        guest = create(:event_participation, event: hosted)

        remove

        expect(rows_of).to be_empty
        expect(EventParticipation.where(user: user).pluck(:event_id))
          .to match_array([ ended, canceled, outside, another ].map(&:id))
        expect(waiting.reload.status).to eq("participating")
        expect([ Post.exists?(post.id), Comment.exists?(comment.id), Event.exists?(hosted.id) ]).to eq([ true, true, true ])
        expect(EventParticipation.exists?(guest.id)).to be(true)
      end
    end

    it "外された人は、もう一度申請できる" do
      join_group

      remove

      expect(described_class.join(group_id: group.id, user: user)).to eq("pending")
    end

    it "途中の繰り上げが失敗したら、先の取り消しも、外すのも戻る" do
      join_group
      events = 2.times.map { group_event(group: group) }
      participations = events.map { |event| create(:event_participation, event: event, user: user) }
      calls = 0
      allow(EventParticipationService).to receive(:promote!).and_wrap_original do |original, event|
        calls += 1
        raise "繰り上げ失敗" if calls == 2

        original.call(event)
      end

      expect { remove }.to raise_error(RuntimeError, "繰り上げ失敗")

      expect(rows_of.count).to eq(1)
      expect(EventParticipation.where(id: participations.map(&:id)).count).to eq(2)
    end
  end

  it "誰でも入れるグループは、行だけを消して、申し込みは残る" do
    group.update!(join_policy: "open")
    join_group
    participation = create(:event_participation, event: group_event(group: group), user: user)

    queries = recorded_sql { remove }

    expect(queries.grep(/`events`|`event_participations`/)).to be_empty
    expect(rows_of).to be_empty
    expect(participation.reload.status).to eq("participating")
  end

  it "大文字のユーザー名でも同じ人" do
    join_group

    remove("TARO")

    expect(rows_of).to be_empty
  end

  it "ほかの人の行と、ほかのグループの行は消えない" do
    other_group = create(:group, owner: owner)
    join_group
    join_group(user, other_group)
    bystander = join_group(create(:user))

    expect { remove }.to change(GroupMembership, :count).by(-1)

    expect(GroupMembership.exists?(bystander.id)).to be(true)
    expect(GroupMembership.where(group_id: other_group.id, user_id: user.id)).to be_present
  end

  describe "確かめる順" do
    before { join_group }

    %w[member pending stranger other_owner].each do |role|
      it "#{role} は、ないグループと同じ GROUP_NOT_FOUND（相手がいなくても）" do
        actor = role == "other_owner" ? create(:group).owner : create(:user)
        create(:group_membership, group: group, user: actor) if %w[member other_owner].include?(role)
        create(:group_membership, :pending, group: group, user: actor) if role == "pending"

        expect_api_error("GROUP_NOT_FOUND") { remove("taro", by: actor) }
        expect_api_error("GROUP_NOT_FOUND") { remove("nobody", by: actor) }
        expect(rows_of.count).to eq(1)
      end
    end

    it "ないグループは GROUP_NOT_FOUND" do
      expect_api_error("GROUP_NOT_FOUND") { remove(group_id: 0) }
    end

    it "その名前の人がいなければ USER_NOT_FOUND" do
      expect_api_error("USER_NOT_FOUND") { remove("nobody") }
    end

    it "me という名前は、特別に扱わない" do
      expect_api_error("USER_NOT_FOUND") { remove("me") }
    end

    %w[owner OWNER].each do |username|
      it "管理者自身（#{username}）は 422 CANNOT_REMOVE_OWNER で、行は残る" do
        expect { remove(username) }.to raise_error(ApiError) { |error|
          expect([ error.status, error.code, error.message, error.errors ])
            .to eq([ :unprocessable_content, "CANNOT_REMOVE_OWNER", "管理者は外せません", [] ])
        }
        expect(rows_of(owner).count).to eq(1)
      end
    end

    it "メンバーでない人は USER_NOT_FOUND" do
      create(:user, username: "outsider")

      expect_api_error("USER_NOT_FOUND") { remove("outsider") }
    end

    it "承認待ちの人は USER_NOT_FOUND で、承認待ちの行は残る" do
      applicant = create(:group_membership, :pending, group: group, user: create(:user, username: "applicant"))

      expect_api_error("USER_NOT_FOUND") { remove("applicant") }

      expect(applicant.reload.status).to eq("pending")
    end
  end

  it "最初の読み取りで、グループの行を排他ロックする" do
    join_group

    queries = recorded_sql { remove }

    expect(queries.grep(/\ASELECT/).first).to match(/FROM `groups`.*FOR UPDATE/)
  end
end

# 返事を作るときにグループを読み直すと、その間に消えたグループで 500 になる
RSpec.describe GroupMembershipService, "承認の返事に使うグループ" do
  let(:owner) { create(:user) }
  let(:group) { create(:group, :approval, owner: owner) }
  let(:user) { create(:user, username: "taro") }

  %w[pending member].each do |status|
    it "#{status} の行に、ロックで読んだグループが入っている" do
      create(:group_membership, *(status == "pending" ? [ :pending ] : []), group: group, user: user)

      membership, _approved = described_class.approve(owner: owner, group_id: group.id, username: "taro")

      expect(membership.association(:group)).to be_loaded
      expect(membership.group.owner_id).to eq(owner.id)
    end
  end
end
