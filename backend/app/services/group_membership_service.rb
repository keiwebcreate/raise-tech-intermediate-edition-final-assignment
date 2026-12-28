# 参加・申請・退会・取り下げ・承認・お断り・外す（group.md 4.4〜4.6・4.8・7章、detailed-design.md 5.1）。
# メンバーを変える処理は、いつも最初に GroupLock で groups の行をロックする（同じグループの処理が1つずつ順番になる。
# ロックしないと、取り下げられた申請を「承認した」ことにしてしまう）。
# 参加方法・自分の行・承認待ちの行は、すべてロックのあとに読む
class GroupMembershipService
  class << self
    # 新しくできた行の status を返す。もうメンバー・承認待ちなら何もせず nil
    def join(group_id:, user:)
      GroupLock.call(group_id: group_id) do |group|
        next if GroupMembership.exists?(group_id: group.id, user_id: user.id)

        status = group.join_policy == "open" ? "member" : "pending"
        GroupMembership.create!(group: group, user: user, status: status,
                                joined_at: (Time.current if status == "member"))
        NotificationCreator.join_requested(group: group, user: user) if status == "pending"
        status
      end
    end

    # 退会も、申請の取り下げも、行を消す。どちらでもなければ何もしない。
    # 承認制のグループの退会は、中のイベントの申し込みも取り消す
    def leave(group_id:, user:)
      GroupLock.call(group_id: group_id) do |group|
        raise ApiError.owner_cannot_leave if group.owner_id == user.id

        membership = GroupMembership.find_by(group_id: group.id, user_id: user.id) or next
        delete_membership(group, membership, user)
        nil
      end
    end

    # メンバーを外す（group.md 4.8）。管理者だけ。外された人の投稿・イベント・コメントは残る。本人には知らせない。
    # 承認待ちの人は、メンバーではないので外せない（断るのは reject）
    def remove(owner:, group_id:, username:)
      GroupLock.call(group_id: group_id, owner: owner) do |group|
        membership = find_membership(group, username)
        raise ApiError.cannot_remove_owner if membership&.user_id == group.owner_id
        raise ApiError.user_not_found unless membership&.status == "member"

        delete_membership(group, membership, membership.user)
        nil
      end
    end

    # [ メンバーの行, 今回承認したか ] を返す。もうメンバーなら何も変えない
    def approve(owner:, group_id:, username:)
      GroupLock.call(group_id: group_id, owner: owner) do |group|
        membership = find_membership(group, username)
        raise ApiError.join_request_not_found unless membership
        next [ membership, false ] if membership.status == "member"

        membership.update!(status: "member", joined_at: Time.current)
        NotificationCreator.join_approved(group: group, user_ids: [ membership.user_id ])
        [ membership, true ]
      end
    end

    # 承認待ちの行だけを消す。通知はしない
    def reject(owner:, group_id:, username:)
      GroupLock.call(group_id: group_id, owner: owner) do |group|
        membership = find_membership(group, username)
        raise ApiError.join_request_not_found unless membership&.status == "pending"

        membership.destroy!
        nil
      end
    end

    private

    # 退会と「外す」で共通。承認制のグループのメンバーなら、中のイベントの申し込みを取り消してから、行を消す
    def delete_membership(group, membership, user)
      if group.withdraws_applications?(membership.status)
        EventParticipationService.withdraw_all(user: user, events: Event.in_group(group))
      end
      membership.destroy!
    end

    # 返事で読み直さないように、読んである人とグループを行に入れる
    def find_membership(group, username)
      user = User.find_by(username: username)
      membership = user && GroupMembership.find_by(group_id: group.id, user_id: user.id)
      membership&.tap do |row|
        row.user = user
        row.group = group
      end
    end
  end
end
