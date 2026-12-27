# グループ（group.md 3章・5章、database-design.md 3.16）。
# has_many は置かない（1件ずつ数える書き方を防ぐ。数は GroupStats でまとめて読む）
class Group < ApplicationRecord
  NAME_MAX_LENGTH = 50
  DESCRIPTION_MAX_LENGTH = 500
  JOIN_POLICIES = %w[open approval].freeze

  # 管理者（グループを作った人）
  belongs_to :owner, class_name: "User"

  # open は Ruby にもある名前なので、scope とメソッドは作らない
  enum :join_policy, JOIN_POLICIES.index_with(&:itself), scopes: false, instance_methods: false,
                                                       validate: { message: "参加方法を選んでください" }

  normalizes :name, with: ->(value) { User.trim(value) }
  # 途中の改行は残る。空になったら「書いていない」
  normalizes :description, with: ->(value) { User.trim(value).presence }

  before_save :set_name_normalized

  # 空だけでなく、見えない文字だけの名前も「入力していない」（表示名と同じ）
  validate :name_must_be_visible
  validates :name, length: { maximum: NAME_MAX_LENGTH, message: "グループ名は50文字以内で入力してください" }
  # 目に見えない文字は、表示名と同じ決まり
  validates :name, format: { without: User::DISPLAY_NAME_FORBIDDEN, message: "グループ名に使えない文字が含まれています" }
  validates :description,
            length: { maximum: DESCRIPTION_MAX_LENGTH, message: "説明は500文字以内で入力してください" }

  # 承認制か（enum のメソッドは作らないので、ここに書く）
  def approval?
    join_policy == "approval"
  end

  # 参加中か（member の行がある）。管理者も member の行を持つ。承認待ちは入らない
  def member?(user)
    GroupMembership.exists?(group_id: id, user_id: user.id, status: "member")
  end

  # 中身（メンバーの一覧・投稿・イベント）を見てよいか（N-25）。承認待ちの人は見られない
  def contents_visible_to?(user)
    join_policy == "open" || member?(user)
  end

  # 退会すると、中のイベントの申し込みが取り消しになる立場か（group.md 4.6）。
  # status は member・pending・owner・nil。承認制のグループのメンバーだけ（管理者は退会できない）
  def withdraws_applications?(status)
    approval? && status == "member"
  end

  private

  def name_must_be_visible
    errors.add(:name, "グループ名を入力してください") unless VisibleText.any?(name)
  end

  # NFKC で文字が増える（「ﷺ」は18文字になる）ので、列の長さに切る
  def set_name_normalized
    self.name_normalized = TextNormalizer.call(name)[0, User::NORMALIZED_MAX_LENGTH]
  end
end
