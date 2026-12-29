# グループの名前・説明・参加方法を変える（GR-08。group.md 4.8・7.3）。管理者だけ。
# 送られた項目だけ変える。誤りが1つでもあれば、何も変えない
class GroupEditor
  # 1回の SQL で消すリポストの数
  BATCH_SIZE = 1000
  DESCRIPTION_MESSAGE = "説明は#{Group::DESCRIPTION_MAX_LENGTH}文字以内で入力してください"

  # attributes は name・description・join_policy（送られたものだけ）。保存した Group を返す
  def self.call(owner:, group_id:, attributes:)
    new(attributes).call(owner, group_id)
  end

  def initialize(attributes)
    @attributes = attributes
  end

  def call(owner, group_id)
    GroupLock.call(group_id: group_id, owner: owner) do |group|
      assign(group)
      validate!(group)
      group.save!
      apply_join_policy(group) if group.saved_change_to_join_policy?
      group
    end
  end

  private

  # 型の違う値は、黙って落とさずに誤りにする。文字でない名前と参加方法は nil にして、モデルに誤りを出させる
  # （配列の参加方法は、そのまま入れると enum の確かめを通ってしまう）
  def assign(group)
    group.name = string_or_nil(:name) if @attributes.key?(:name)
    group.join_policy = string_or_nil(:join_policy) if @attributes.key?(:join_policy)
    group.description = @attributes[:description] if @attributes.key?(:description) && description_readable?
  end

  def validate!(group)
    group.validate
    # validate は errors を消すので、あとに足す
    group.errors.add(:description, DESCRIPTION_MESSAGE) unless description_readable?
    raise ActiveRecord::RecordInvalid, group if group.errors.any?
  end

  def string_or_nil(key)
    value = @attributes[key]
    value if value.is_a?(String)
  end

  def description_readable?
    @attributes[:description].nil? || @attributes[:description].is_a?(String)
  end

  # 参加方法が変わったときにすること。グループの行をロックしたまま、同じトランザクションで行う
  def apply_join_policy(group)
    if group.approval?
      close_to_members(group)
    else
      approve_all_pending(group)
    end
  end

  # 承認制にすると、中の投稿はリポストできなくなり、メンバーでない人はイベントに出られなくなる。
  # ロックの順は グループ → 投稿 → イベント → 申し込み。リポストを消すのは最後
  # （先に消すと、投稿の削除〈投稿 → 連鎖でリポスト〉と待ち合う）
  def close_to_members(group)
    posts = lock_posts(group)
    EventParticipationService.withdraw_non_members(group: group, locked_posts: posts)
    delete_reposts(posts.keys)
  end

  # リポストがある投稿と、イベントの投稿を、id の小さい順にまとめて共有ロックする（投稿の削除と順番にする）。
  # グループをロックしているので、このあとに増えることはない。{ id => Post } を返す
  def lock_posts(group)
    ids = Repost.joins(:post).where(posts: { group_id: group.id }).distinct.pluck(:post_id) |
          Event.in_group(group).pluck(:post_id)
    Post.where(id: ids).order(:id).lock("FOR SHARE").index_by(&:id)
  end

  def delete_reposts(post_ids)
    Repost.where(post_id: post_ids).order(:id).pluck(:id).each_slice(BATCH_SIZE) do |ids|
      Repost.where(id: ids).delete_all
    end
  end

  # 承認待ちの人は、全員メンバーにする。申請した日時（created_at）は変えない（並びは、同じ日時なら申請した順）
  def approve_all_pending(group)
    now = Time.current
    pending = GroupMembership.where(group_id: group.id, status: "pending")
    # 知らせる相手は、変える前に読む（変えたあとは、前からのメンバーと見分けられない）
    user_ids = pending.pluck(:user_id)
    # status と joined_at は CHECK 制約があるので、必ず一緒に変える
    pending.update_all(status: "member", joined_at: now, updated_at: now)
    NotificationCreator.join_approved(group: group, user_ids: user_ids)
  end
end
