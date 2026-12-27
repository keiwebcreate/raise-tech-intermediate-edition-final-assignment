# PostDetail（投稿の詳細。detailed-design.md 3.3）。投稿した人にフォローのボタンを出すので、author が UserListItem。
# params は PostResource のものと、UserListItemResource の viewer・follow_status
class PostDetailResource < PostResource
  one :user, key: :author, resource: UserListItemResource
end
