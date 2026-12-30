# UserProfile（detailed-design.md 3.1）。params は UserProfile.call の返事
class UserProfileResource < UserListItemResource
  attribute(:joined_at, &:created_at)
  attribute(:following_count) { params[:following_count] }
  attribute(:follower_count) { params[:follower_count] }
  attribute(:read_count) { params[:read_count] }
  attribute(:draft_count) { params[:draft_count] } # 自分を見るときだけ数。ほかの人は null
end
