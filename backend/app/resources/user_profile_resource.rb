# UserProfile（detailed-design.md 3.1。draftCount は記事を作るときに足す）。params は UserProfile.call の返事
class UserProfileResource < UserListItemResource
  attribute(:joined_at, &:created_at)
  attribute(:following_count) { params[:following_count] }
  attribute(:follower_count) { params[:follower_count] }
  attribute(:read_count) { params[:read_count] }
end
