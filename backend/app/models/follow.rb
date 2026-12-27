# フォロー（profile.md、database-design.md 3.3）。
# follower がフォロー「する」人、following がフォロー「される」人（取り違えないこと）
class Follow < ApplicationRecord
  belongs_to :follower, class_name: "User"
  belongs_to :following, class_name: "User"
end
