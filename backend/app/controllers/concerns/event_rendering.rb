# 投稿の id で指したイベントを探して、EventDetail を返す。PostRendering も一緒に読み込んで使う
module EventRendering
  private

  # イベントでない投稿も 404。サービスのトランザクションの前に探す（中では、ふつうの読み取りを先にしない）
  def find_event
    post = Post.visible_to(current_user).where(post_type: "event").includes(:event).find_by(id: params[:id])
    post&.event or raise ApiError.post_not_found
  end

  # 返事は、サービスが確定したあとの状態。開催者が同時に投稿を消すことがあるので、投稿と一緒に読み直す
  # （消えていれば 404。event.post も一緒に入るので、返事を作る途中で消えても nil にならない）
  def render_event
    # 何もしなかった操作のあとは、前の読み取りの控え（クエリキャッシュ）が残るので使わない
    event = Post.uncached { find_event }
    render json: EventDetailResource.new(event, params: event_detail_params(event)).serialize
  end
end
