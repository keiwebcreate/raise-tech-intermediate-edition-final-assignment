# Post の形（PostResource とその仲間）を返すコントローラーで、返事に要るものをそろえる
module PostRendering
  private

  # EventDetail の participantsPreview に出す人数
  PARTICIPANTS_PREVIEW_SIZE = 5

  # posts は返す投稿の並び。いいねの数などは、ここでまとめて読んでおく。
  # 一覧で投稿を読むときは includes(:event) を付ける（N+1 を起こさない）
  def post_resource_params(posts)
    { current_user: current_user, stats: PostStats.for(viewer: current_user, post_ids: posts.map(&:id)),
      event_stats: EventStats.for(viewer: current_user, events: posts.filter_map(&:event)) }
  end

  def render_post(post, status: :ok)
    render json: PostResource.new(post, params: post_resource_params([ post ])).serialize, status: status
  end

  # EventDetail を1件返すのに要るもの（申し込み・取り消しの返事）
  def event_detail_params(event)
    { current_user: current_user, event_stats: EventStats.for(viewer: current_user, events: [ event ]),
      participants_preview: participants_preview(event) }
  end

  # 参加者（開催者は入れない）を、申し込んだ順に
  def participants_preview(event)
    event.event_participations.where(status: "participating").applied_order
         .includes(:user).limit(PARTICIPANTS_PREVIEW_SIZE).map(&:user)
  end
end
