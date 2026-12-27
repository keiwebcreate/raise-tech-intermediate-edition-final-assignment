# PostDetail（投稿の詳細。detailed-design.md 3.3）。投稿した人にフォローのボタンを出すので、author が UserListItem。
# イベントは EventDetail にする。
# params は PostResource のものと、UserListItemResource の viewer・follow_status、EventDetailResource の participants_preview
class PostDetailResource < PostResource
  one :user, key: :author, resource: UserListItemResource
  attribute(:event) { |post| post.event && EventDetailResource.new(post.event, params: params).to_h }
end
