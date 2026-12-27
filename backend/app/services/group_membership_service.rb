# 参加・申請・退会・取り下げ・承認・お断り（group.md 4.4〜4.6・7章、detailed-design.md 5.1）。
# メンバーを変える処理は、いつも最初に groups の行をロックする（同じグループの処理が1つずつ順番になる。
# ロックしないと、取り下げられた申請を「承認した」ことにしてしまう）。
# 参加方法・自分の行・承認待ちの行は、すべてロックのあとに読む
class GroupMembershipService
  class << self
    # 新しくできた行の status を返す。もうメンバー・承認待ちなら何もせず nil
    def join(group_id:, user:)
      with_locked(Group.all, group_id) do |group|
        next if GroupMembership.exists?(group_id: group.id, user_id: user.id)

        status = group.join_policy == "open" ? "member" : "pending"
        GroupMembership.create!(group: group, user: user, status: status,
                                joined_at: (Time.current if status == "member"))
        # 通知 #14（承認待ちになったとき）は、通知の機能でここに足す
        status
      end
    end

    # 退会も、申請の取り下げも、行を消す。どちらでもなければ何もしない。
    # 承認制のグループの退会は、中のイベントの申し込みも取り消す
    def leave(group_id:, user:)
      with_locked(Group.all, group_id) do |group|
        raise ApiError.owner_cannot_leave if group.owner_id == user.id

        membership = GroupMembership.find_by(group_id: group.id, user_id: user.id) or next
        if group.withdraws_applications?(membership.status)
          EventParticipationService.withdraw_all(user: user, events: Event.in_group(group))
        end
        membership.destroy!
        nil
      end
    end

    # [ メンバーの行, 今回承認したか ] を返す。もうメンバーなら何も変えない
    def approve(owner:, group_id:, username:)
      with_locked(owned_by(owner), group_id) do |group|
        membership = find_membership(group, username)
        raise ApiError.join_request_not_found unless membership
        next [ membership, false ] if membership.status == "member"

        membership.update!(status: "member", joined_at: Time.current)
        # 通知 #15 は、ここに足す
        [ membership, true ]
      end
    end

    # 承認待ちの行だけを消す。通知はしない
    def reject(owner:, group_id:, username:)
      with_locked(owned_by(owner), group_id) do |group|
        membership = find_membership(group, username)
        raise ApiError.join_request_not_found unless membership&.status == "pending"

        membership.destroy!
        nil
      end
    end

    private

    # 管理者でない人には、グループがないのと同じに見せる（N-24）
    def owned_by(owner)
      Group.where(owner_id: owner.id)
    end

    # ★行のロックを、トランザクションの最初の読み取りにする。先にふつうに読むと、
    # ロックのあとも古い状態が見える（database-design.md 6.1）。
    # 退会でイベントの申し込みを触るので、READ COMMITTED にする（同じ章の6）
    def with_locked(scope, group_id)
      Group.transaction(isolation: :read_committed) do
        group = scope.lock.find_by(id: group_id) or raise ApiError.group_not_found
        yield group
      end
    end

    def find_membership(group, username)
      user = User.find_by(username: username)
      membership = user && GroupMembership.find_by(group_id: group.id, user_id: user.id)
      membership&.tap { |row| row.user = user }
    end
  end
end
