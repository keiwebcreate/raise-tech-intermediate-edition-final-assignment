# イベントの複製の元を読む（event.md 4.11・7.2、EV-10）。新しいイベントの保存は POST /api/posts なので、ここは読むだけ
class EventCopy
  # group_postable は、元の出す場所に今も投稿できるか
  Result = Data.define(:post, :group_postable)

  def self.call(host:, post_id:)
    # ★本人の id を SQL の条件に入れる（他人のイベントのオンラインの URL を読み出さない。N-24・N-25）。
    # 本人の投稿は Post.visible_to に必ず入るので、それは通さない
    post = Post.includes(:event, :book, :group).find_by(id: post_id, user_id: host.id, post_type: "event")
    # 投稿を読んだあとに、同じ投稿が消されていることがある（event がない）
    raise ApiError.post_not_found unless post&.event
    # 投稿とグループは別々の SQL で読むので、間にグループごと消えることがある。
    # そのときは投稿ももうないので、「グループの外」と取り違えずに 404 にする
    raise ApiError.post_not_found if post.group_id && !post.group

    # グループの外は、いつも投稿できる。グループは、投稿するときと同じ決まり（PostInput.find_group）
    Result.new(post: post, group_postable: post.group_id.nil? || post.group.member?(host))
  end
end
