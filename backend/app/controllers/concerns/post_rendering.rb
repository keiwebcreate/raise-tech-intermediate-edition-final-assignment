# Post の形（PostResource とその仲間）を返すコントローラーで、返事に要るものをそろえる
module PostRendering
  private

  # posts は返す投稿の並び。いいねの数などは、ここでまとめて読んでおく
  def post_resource_params(posts)
    { current_user: current_user, stats: PostStats.for(viewer: current_user, post_ids: posts.map(&:id)) }
  end
end
