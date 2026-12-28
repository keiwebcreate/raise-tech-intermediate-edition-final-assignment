# 通知を作る（NT-01。notification.md 3章）。
# どの関数も、きっかけの処理と同じトランザクションの中から呼ぶ（作るのに失敗したら、きっかけも一緒に戻る）。
# した人と知らせる相手が同じなら作らない。通知はいつも、きっかけの行を保存したあとに作る
class NotificationCreator
  def self.post_liked(post:, actor:)
    create(recipient_id: post.user_id, actor: actor, type: "post_liked", post_id: post.id,
           dedupe_key: "post_liked:#{actor.id}:#{post.id}")
  end

  def self.comment_liked(comment:, actor:)
    return unless recipient_can_see?(comment.post, comment)

    create(recipient_id: comment.user_id, actor: actor, type: "comment_liked",
           post_id: comment.post_id, comment_id: comment.id,
           dedupe_key: "comment_liked:#{actor.id}:#{comment.id}")
  end

  # 投稿へのコメントは投稿した人へ、返信は返信先を書いた人へ（返信では、投稿した人には知らせない）
  def self.commented(comment:)
    parent = comment.parent_comment
    return if parent && !recipient_can_see?(comment.post, parent)

    create(recipient_id: parent ? parent.user_id : comment.post.user_id, actor: comment.user,
           type: parent ? "comment_replied" : "post_commented",
           post_id: comment.post_id, comment_id: comment.id, excerpt: excerpt(comment.content))
  end

  def self.followed(user:, actor:)
    create(recipient_id: user.id, actor: actor, type: "followed", dedupe_key: "followed:#{actor.id}:#{user.id}")
  end

  # コメントを書いた人が、今もその投稿を見られるか（N-25）。グループの外の投稿は誰でも見られるので、確かめない
  def self.recipient_can_see?(post, comment)
    post.group_id.nil? || Post.visible_to(comment.user).exists?(post.id)
  end

  # dedupe_key の重なり（押し直し）は、ここで受けて何もしない。外へ出すと、呼んだ側の
  # 「もういいねしていた」の受け方に混ざり、いいねまで取り消される
  def self.create(recipient_id:, actor:, type:, **attributes)
    return if recipient_id == actor.id

    Notification.insert!({ recipient_id: recipient_id, actor_id: actor.id, notification_type: type,
                           created_at: Time.current, **attributes })
  rescue ActiveRecord::RecordNotUnique
    nil
  end

  def self.excerpt(content)
    return content if content.length <= Notification::EXCERPT_LENGTH

    "#{content[0, Notification::EXCERPT_LENGTH]}…"
  end
  private_class_method :recipient_can_see?, :create, :excerpt
end
