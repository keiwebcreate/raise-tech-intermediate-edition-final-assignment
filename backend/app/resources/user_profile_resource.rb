# プロフィールの基本（detailed-design.md 3.1 の UserProfile のうち、今ある項目。フォローの項目は作る順4で足す）
class UserProfileResource < UserSummaryResource
  attribute(:is_me) { |user| user.id == params[:viewer].id }
  attributes :bio
  attribute(:joined_at, &:created_at)
  attribute(:read_count) { params[:read_count] }
end
