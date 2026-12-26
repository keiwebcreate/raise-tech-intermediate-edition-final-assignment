# UserSummary（投稿した人などを小さく出す形。detailed-design.md 3.1）
class UserSummaryResource
  include Alba::Resource

  transform_keys :lower_camel
  attributes :id, :username, :display_name
  # アイコンの機能ができるまで null（画面が初期のアイコンを出す）
  attribute(:icon_url) { nil }
end
