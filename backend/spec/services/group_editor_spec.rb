require "rails_helper"

RSpec.describe GroupEditor, "通知（②）" do
  include EventNotificationHelpers
  before { event_notification_fixture }

  it "全員承認は今回の承認待ちだけへ、新しいグループ名で #15 を一括で届ける" do
    @group.update!(join_policy: "approval")
    @people.first(2).each { |user| create(:group_membership, :pending, group: @group, user: user) }
    create(:group_membership, group: @group, user: @people[2])
    elsewhere = create(:group, :approval, owner: @host)
    create(:group_membership, :pending, group: elsewhere, user: @people[3])
    queries = recorded_sql { edit_group(name: "変更後の名前", join_policy: "open") }
    @group.reload
    expect_notices(*@people.first(2).map { |user| group_notice("group_join_approved", user) })
    expect(notification_inserts(queries).size).to eq(1)
    expect { edit_group(join_policy: "open") }.not_to change(Notification, :count)
  end

  it "名前と説明だけの変更や参加方法の送り直しでは通知しない" do
    create(:group_membership, :pending, group: @group, user: @people[0])
    edit_group(name: "名前だけ", description: "説明だけ", join_policy: "open")
    expect_notices
    expect(GroupMembership.where(group: @group, user: @people[0]).sole.status).to eq("pending")
  end

  it "承認制へ変えると非メンバーの参加と待ちに #13 だけが届く" do
    seat(@people[0])
    seat(@people[1], status: "waiting")
    create(:group_membership, group: @group, user: @people[2])
    seat(@people[2])
    edit_group(join_policy: "approval")
    expect_notices(*@people.first(2).map { |user| event_notice("event_application_revoked", user, post_id: nil) })
    expect(EventParticipation.where(event: @event).pluck(:user_id)).to eq([ @people[2].id ])
  end
end

RSpec.describe "承認制への変更とリポスト（#112 受け渡し7）" do
  include AccountDeletionHelpers
  let(:owner) { create(:user) }
  let(:group) { create(:group, owner: owner) }

  def edit(**attributes)
    GroupEditor.call(owner: owner, group_id: group.id, attributes: attributes)
  end

  def fixture
    @inside = create(:post, group: group, user: owner)
    @gone = create_list(:repost, 2, post: @inside)
    @kept = [ create(:repost), create(:repost, post: create(:post, group: create(:group))) ]
  end

  it "中のリポストだけ消し、別グループと外は残し、openへ戻しても復活しない" do
    fixture
    edit(join_policy: "approval")
    expect(Repost.ids).to match_array(@kept.map(&:id))
    expect(Post.exists?(@inside.id)).to be(true)
    edit(join_policy: "open")
    expect(Repost.ids).to match_array(@kept.map(&:id))
  end

  it "名前だけ・参加方法の送り直しではリポストを消さない" do
    fixture
    before = Repost.order(:id).map(&:attributes)
    edit(name: "名前だけ", join_policy: "open")
    expect(Repost.order(:id).map(&:attributes)).to eq(before)
  end

  it "リポストを消したあとに失敗したら名前・参加方法・申し込み・通知・全リポストを戻す" do
    fixture
    event = group_event(group: group)
    create(:event_participation, event: event)
    before = [ table_counts, Repost.order(:id).map(&:attributes), group.reload.attributes ]
    hook = sql_hook(/\ADELETE FROM `reposts`/, on: :finish) { raise "リポスト削除の失敗" }
    expect { with_sql_hook(hook) { edit(name: "変更後", join_policy: "approval") } }
      .to raise_error(RuntimeError, "リポスト削除の失敗")
    expect(hook.count).to eq(1)
    expect([ table_counts, Repost.order(:id).map(&:attributes), group.reload.attributes ]).to eq(before)
  end

  it "対象投稿とイベント投稿を重複なくid順に1回で共有ロックし、申し込みの取り消しのあとidで消す" do
    fixture
    event = group_event(group: group)
    create(:repost, post: event.post)
    create(:event_participation, event: event)
    create(:post, group: group, user: owner) # 対象外の投稿
    queries = recorded_sql { edit(join_policy: "approval") }
    locks = queries.grep(/\ASELECT .*FROM `posts`.*FOR SHARE/)
    expect(locks.size).to eq(1)
    expect(locks.sole).to match(/ORDER BY `posts`.`id` ASC/)
    lock = queries.index(locks.sole)
    withdrawal = queries.index { |sql| sql.start_with?("DELETE FROM `event_participations`") }
    deletion = queries.index { |sql| sql.start_with?("DELETE FROM `reposts`") }
    expect([ lock, withdrawal, deletion ]).to all(be_present)
    expect(lock).to be < withdrawal
    expect(withdrawal).to be < deletion
    expect(queries[deletion]).to include("`reposts`.`id`")
    expect(queries[deletion]).not_to include("`post_id`")
    expect(Repost.ids).to match_array(@kept.map(&:id))
  end

  it "1001行を1000件ずつidで消す" do
    owner
    group
    Post.insert_all!(Array.new(1001) do |i|
      { user_id: owner.id, group_id: group.id, post_type: "normal", content: "一括#{i}", created_at: Time.current }
    end)
    Repost.insert_all!(Post.where(group: group).ids.map do |id|
      { post_id: id, user_id: owner.id, created_at: Time.current }
    end)
    kept = create(:repost)
    queries = recorded_sql { edit(join_policy: "approval") }
    deletes = queries.grep(/\ADELETE FROM `reposts`/)
    expect(deletes.size).to eq(2)
    expect(deletes).to all(include("`reposts`.`id`"))
    expect(Repost.ids).to eq([ kept.id ])
  end
end

# グループの名前・説明・参加方法の変更（GR-08。group.md 4.8・7.3）。
# まだないクラスを読み込み時に参照すると全部のテストが止まるので、説明は文字列にする
RSpec.describe "グループの変更（GroupEditor）" do
  include GroupPostsHelpers

  let(:owner) { create(:user) }
  let(:group) { create(:group, owner: owner, name: "読書会", description: "本の話") }
  let(:approval) { create(:group, :approval, owner: owner, name: "読書会", description: "本の話") }

  def edit(attributes, target: group, by: owner)
    GroupEditor.call(owner: by, group_id: target.id, attributes: attributes)
  end

  # グループ・そのメンバーと承認待ち・すべての申し込み
  def snapshot(target)
    [ Group.find(target.id).attributes,
      GroupMembership.where(group_id: target.id).order(:id).map(&:attributes),
      EventParticipation.order(:id).map(&:attributes) ]
  end

  def statuses(target)
    GroupMembership.where(group_id: target.id).order(:id).pluck(:user_id, :status)
  end

  describe "名前と説明" do
    it "送った項目だけ変えて、保存した Group を返す。name_normalized も一緒に変わる" do
      result = edit({ name: "ＢＯＯＫ会" })

      expect(result).to be_a(Group)
      expect(result.id).to eq(group.id)
      expect(group.reload).to have_attributes(name: "ＢＯＯＫ会", name_normalized: "book会", description: "本の話",
                                              join_policy: "open")
    end

    it "名前の前後の空白は取り除く（作るときと同じ決まり）" do
      edit({ name: "  新しい会　" })

      expect(group.reload.name).to eq("新しい会")
    end

    it "説明だけを変えられる" do
      edit({ description: "新しい説明" })

      expect(group.reload).to have_attributes(name: "読書会", description: "新しい説明")
    end

    [ nil, "", "  　\n " ].each do |value|
      it "説明の #{value.inspect} は「書いていない」にする" do
        edit({ description: value })

        expect(group.reload.description).to be_nil
      end
    end

    it "何も送らなければ、何も変えない" do
      group
      before = snapshot(group)

      travel 1.day do
        expect(edit({}).id).to eq(group.id)
      end

      expect(snapshot(group)).to eq(before)
    end
  end

  describe "承認制 → 誰でも入れる" do
    it "承認待ちの行を1回の UPDATE でメンバーにする。参加と更新の日時は今、申請した日時は変わらない" do
      rows = %w[carol alice bob].map do |name|
        create(:group_membership, :pending, group: approval, user: create(:user, username: name),
                                            created_at: 2.days.ago, updated_at: 2.days.ago)
      end
      existing = create(:group_membership, group: approval, joined_at: 1.week.ago, updated_at: 1.week.ago)
      elsewhere = create(:group_membership, :pending, group: create(:group, :approval, owner: owner))
      requested_at = rows.map { |row| row.reload.created_at }
      unchanged = [ existing, elsewhere, GroupMembership.find_by!(group_id: approval.id, user_id: owner.id) ]
      before = unchanged.map { |row| row.reload.attributes }

      queries = nil
      freeze_time do
        queries = recorded_sql { edit({ join_policy: "open" }, target: approval) }

        rows.zip(requested_at).each do |row, created_at|
          expect(row.reload).to have_attributes(status: "member", joined_at: Time.current, updated_at: Time.current,
                                                created_at: created_at)
        end
      end

      expect(queries.grep(/\AUPDATE `group_memberships`/).size).to eq(1)
      expect(unchanged.map { |row| row.reload.attributes }).to eq(before)
      expect(approval.reload.join_policy).to eq("open")
    end

    it "承認した人の並びは、前からのメンバーのあとに、申請した順" do
      travel_to(2.weeks.ago) { approval }
      create(:group_membership, group: approval, user: create(:user, username: "old_member"), joined_at: 1.week.ago)
      travel_to(1.day.ago) do
        %w[carol alice bob].each do |name|
          create(:group_membership, :pending, group: approval, user: create(:user, username: name))
        end
      end

      edit({ join_policy: "open" }, target: approval)

      rows, _next_cursor = GroupMemberList.call(user: owner, group_id: approval.id, cursor: nil)
      expect(rows.map { |row| row.user.username }).to eq([ owner.username, "old_member", "carol", "alice", "bob" ])
    end

    it "申し込みには何もしない" do
      event = group_event(group: approval)
      create(:event_participation, event: event) # メンバーの行がない人（この向きでは消さないことを見る）
      before = EventParticipation.order(:id).map(&:attributes)

      edit({ join_policy: "open" }, target: approval)

      expect(EventParticipation.order(:id).map(&:attributes)).to eq(before)
    end
  end

  describe "誰でも入れる → 承認制" do
    it "メンバーでない人の申し込みだけを消し、メンバーのキャンセル待ちで繰り上げる。メンバーの行は変わらない" do
      seated, waiting = create_list(:user, 2)
      [ seated, waiting ].each { |user| create(:group_membership, group: group, user: user) }
      stranger, other = create_list(:user, 2)
      event = group_event(group: group, capacity: 2)
      create(:event_participation, event: event, user: stranger)
      create(:event_participation, event: event, user: seated)
      create(:event_participation, :waiting, event: event, user: other, created_at: 2.minutes.ago)
      create(:event_participation, :waiting, event: event, user: waiting, created_at: 1.minute.ago)
      members = GroupMembership.where(group_id: group.id).order(:id).map(&:attributes)

      edit({ join_policy: "approval" })

      expect(group.reload.join_policy).to eq("approval")
      expect(EventParticipation.where(event: event).pluck(:user_id, :status))
        .to match_array([ [ seated.id, "participating" ], [ waiting.id, "participating" ] ])
      expect(GroupMembership.where(group_id: group.id).order(:id).map(&:attributes)).to eq(members)
    end

    it "途中の繰り上げが失敗したら、名前も参加方法も申し込みも、すべて戻る" do
      member = create(:group_membership, group: group).user
      2.times do
        event = group_event(group: group, capacity: 2)
        create(:event_participation, event: event)
        create(:event_participation, event: event)
        create(:event_participation, :waiting, event: event, user: member)
      end
      before = snapshot(group)
      calls = 0
      allow(EventParticipationService).to receive(:promote!).and_wrap_original do |original, event|
        calls += 1
        raise "繰り上げ失敗" if calls == 2

        original.call(event)
      end

      expect { edit({ name: "変更後", join_policy: "approval" }) }.to raise_error(RuntimeError, "繰り上げ失敗")

      expect(snapshot(group)).to eq(before)
    end
  end

  describe "参加方法が変わらないとき" do
    # 本物にはない行を置き、向きごとの処理が動けば気づけるようにする
    it "承認制に「承認制」を送っても、承認待ちも申し込みも変わらない" do
      create(:group_membership, :pending, group: approval)
      create(:event_participation, event: group_event(group: approval))
      before = [ statuses(approval), EventParticipation.order(:id).map(&:attributes) ]

      edit({ name: "新しい名前", join_policy: "approval" }, target: approval)

      expect([ statuses(approval), EventParticipation.order(:id).map(&:attributes) ]).to eq(before)
      expect(approval.reload.name).to eq("新しい名前")
    end

    it "誰でも入れるに「誰でも入れる」を送っても、承認待ちも申し込みも変わらない" do
      create(:group_membership, :pending, group: group)
      create(:event_participation, event: group_event(group: group))
      before = [ statuses(group), EventParticipation.order(:id).map(&:attributes) ]

      edit({ join_policy: "open" })

      expect([ statuses(group), EventParticipation.order(:id).map(&:attributes) ]).to eq(before)
    end

    it "参加方法を送らなければ、承認待ちは変わらない" do
      create(:group_membership, :pending, group: approval)
      before = statuses(approval)

      edit({ name: "新しい名前" }, target: approval)

      expect(statuses(approval)).to eq(before)
      expect(approval.reload.join_policy).to eq("approval")
    end
  end

  describe "誤りがあれば、何も変えない" do
    it "名前の誤りがあれば、参加方法も承認待ちも変わらない" do
      create(:group_membership, :pending, group: approval)
      before = snapshot(approval)

      expect(post_error { edit({ name: "", join_policy: "open" }, target: approval) }).to be_present

      expect(snapshot(approval)).to eq(before)
    end

    it "参加方法の誤りがあれば、名前も説明も変わらない" do
      group
      before = snapshot(group)

      expect(post_error { edit({ name: "新しい名前", description: "新しい説明", join_policy: "secret" }) }).to be_present

      expect(snapshot(group)).to eq(before)
    end

    it "承認制への変更でも、名前の誤りがあれば申し込みは残る" do
      create(:event_participation, event: group_event(group: group))
      before = snapshot(group)

      expect(post_error { edit({ name: "", join_policy: "approval" }) }).to be_present

      expect(snapshot(group)).to eq(before)
    end

    it "説明が文字でも null でもなければ、ほかの項目も変わらない" do
      group
      before = snapshot(group)

      expect(post_error { edit({ name: "新しい名前", description: 1 }) }).to be_present

      expect(snapshot(group)).to eq(before)
    end
  end

  describe "管理者だけ" do
    %w[member pending stranger other_owner].each do |role|
      it "#{role} には、ないグループと同じ 404 で、何も変わらない" do
        create(:group_membership, :pending, group: approval)
        actor = role == "other_owner" ? create(:group).owner : create(:user)
        create(:group_membership, group: approval, user: actor) if %w[member other_owner].include?(role)
        create(:group_membership, :pending, group: approval, user: actor) if role == "pending"
        before = snapshot(approval)

        expect(post_error { edit({ name: "乗っ取り", join_policy: "open" }, target: approval, by: actor) })
          .to eq("GROUP_NOT_FOUND")

        expect(snapshot(approval)).to eq(before)
      end
    end

    it "ないグループは 404" do
      expect(post_error { GroupEditor.call(owner: owner, group_id: 0, attributes: { name: "x" }) })
        .to eq("GROUP_NOT_FOUND")
    end
  end

  it "最初の読み取りで、グループの行を排他ロックする" do
    group

    queries = recorded_sql { edit({ name: "新しい名前" }) }

    expect(queries.grep(/\ASELECT/).first).to match(/FROM `groups`.*FOR UPDATE/)
  end
end
