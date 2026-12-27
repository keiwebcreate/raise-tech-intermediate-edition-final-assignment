# 「参加中」の一覧（group.md 4.2・7章）。2つの区切りを20件ずつ読む（detailed-design.md 2.6）
#   ① メンバーのグループ（新しく参加した順）  目印は { s: 1, t: joined_at, i: 行の id }
#   ② 承認待ちのグループ（新しく申請した順）  目印は { s: 2, i: 行の id }（行は申請のたびに新しくできる）
class JoinedGroups
  class << self
    # [ グループの並び, nextCursor ] を返す
    def call(user:, cursor:)
      section, position = read(cursor)
      rows = section == 2 ? [] : members(user, position)
      # ①が足りなければ、同じページの残りを②の最初から埋める
      rows += pending(user, position: (position if section == 2), size: PageCursor::FETCH_SIZE - rows.size)

      memberships, next_cursor = PageCursor.paginate(rows) { |last| next_position(last) }
      ActiveRecord::Associations::Preloader.new(records: memberships, associations: { group: :owner }).call

      [ memberships.map(&:group), next_cursor ]
    end

    private

    # [ どちらの区切りか, 区切りの中の位置 ]。目印がなければ [ nil, nil ]
    def read(cursor)
      section = PageCursor.decode(cursor, s: :section)&.fetch(:s)
      return [ nil, nil ] unless section

      [ section, PageCursor.decode(cursor, **(section == 1 ? { t: :time, i: :id } : { i: :id })) ]
    end

    def members(user, position)
      scope = GroupMembership.where(user_id: user.id, status: "member")
      if position
        table = GroupMembership.arel_table
        scope = scope.where(table[:joined_at].lt(position[:t])
                                             .or(table[:joined_at].eq(position[:t]).and(table[:id].lt(position[:i]))))
      end
      scope.order(joined_at: :desc, id: :desc).limit(PageCursor::FETCH_SIZE).to_a
    end

    def pending(user, position:, size:)
      return [] unless size.positive?

      # joined_at はいつも NULL だが、条件に付けると索引の順のまま読める
      scope = GroupMembership.where(user_id: user.id, status: "pending", joined_at: nil)
      scope = scope.where(id: ...position[:i]) if position
      scope.order(id: :desc).limit(size).to_a
    end

    def next_position(last)
      last.status == "member" ? { s: 1, t: last.joined_at, i: last.id } : { s: 2, i: last.id }
    end
  end
end
