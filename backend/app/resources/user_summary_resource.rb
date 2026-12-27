# UserSummary（投稿した人などを小さく出す形。detailed-design.md 3.1）
class UserSummaryResource
  include Alba::Resource

  transform_keys :lower_camel
  attributes :id, :username, :display_name
  # 期限付きの URL（作るだけで、S3 は呼ばない）。未設定なら null（画面が初期のアイコンを出す）
  attribute(:icon_url) { |user| user.icon_image_key && MediaStorage.url(user.icon_image_key) }
end
