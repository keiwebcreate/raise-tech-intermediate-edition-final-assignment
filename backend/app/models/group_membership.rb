# グループのメンバー（member）と承認待ち（pending）の行（database-design.md 3.17）。管理者も member の行を持つ
class GroupMembership < ApplicationRecord
  STATUSES = %w[member pending].freeze

  belongs_to :group
  belongs_to :user

  enum :status, STATUSES.index_with(&:itself), scopes: false, instance_methods: false
end
