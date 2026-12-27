# イベントの申し込み（参加者とキャンセル待ち。database-design.md 3.9）。開催者の行は作らない
class EventParticipation < ApplicationRecord
  STATUSES = %w[participating waiting].freeze

  belongs_to :event
  belongs_to :user

  enum :status, STATUSES.index_with(&:itself), scopes: false, instance_methods: false

  # 申し込んだ順（同じ日時は id の小さい順）。キャンセル待ちの順番と、参加者の並び
  def self.applied_order
    order(created_at: :asc, id: :asc)
  end
end
