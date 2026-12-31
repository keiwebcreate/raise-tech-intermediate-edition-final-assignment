# 通知を作る（NT-01。notification.md 3章）。
# どの関数も、きっかけの処理と同じトランザクションの中から呼ぶ（作るのに失敗したら、きっかけも一緒に戻る）。
# した人と知らせる相手が同じなら作らない。通知はいつも、きっかけの行を保存したあとに作る。
# イベントとグループの通知は、まとめて作る。イベントの関数は、イベントの行をロックしたトランザクションの中で呼ぶ
class NotificationCreator
  # まとめて作るときの、1つの SQL に入れる行の数
  BATCH_SIZE = 1000

  def self.post_liked(post:, actor:)
    create(recipient_id: post.user_id, actor: actor, type: "post_liked", post_id: post.id,
           dedupe_key: "post_liked:#{actor.id}:#{post.id}")
  end

  # 取り消してからやり直しても、2回目は作らない（dedupe_key）
  def self.post_reposted(post:, actor:)
    create(recipient_id: post.user_id, actor: actor, type: "post_reposted", post_id: post.id,
           dedupe_key: "post_reposted:#{actor.id}:#{post.id}")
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

  # #7。status は申し込みの行の状態（participating・waiting）
  def self.event_applied(event:, user:, status:)
    type = status == "participating" ? "event_applied" : "event_waitlisted"
    create_all([ event_row(type, event.post.user_id, event, actor_id: user.id) ])
  end

  # #8。events は、その人が参加者だったものだけ
  def self.participation_canceled(events:, user:)
    create_all(events.map do |event|
      event_row("event_participation_canceled", event.post.user_id, event, actor_id: user.id)
    end)
  end

  # #9
  def self.event_promoted(event:, user_ids:)
    create_all(user_ids.map { |user_id| event_row("event_promoted", user_id, event) })
  end

  # #10・#11。time は日時、place は場所が変わったか。両方なら1人に2件
  def self.event_changed(event:, time:, place:)
    types = []
    types << "event_time_changed" if time
    types << "event_place_changed" if place
    return if types.empty?

    create_all(types.product(applications([ event ])).map do |type, (_event_id, user_id)|
      event_row(type, user_id, event)
    end)
  end

  # #12（中止）
  def self.event_called_off(event:)
    create_all(applications([ event ]).map { |_event_id, user_id| event_row("event_canceled", user_id, event) })
  end

  # #12（投稿・グループの削除、退会）。投稿が消えるので、post_id は入れない。
  # actor（消した人）が申し込んでいても、本人には作らない。actor_id の列は NULL（database-design.md 3.20）
  def self.events_removed(events:, actor:)
    by_id = events.index_by(&:id)
    rows = applications(events).reject { |_event_id, user_id| user_id == actor.id }
    create_all(rows.map { |event_id, user_id| event_row("event_canceled", user_id, by_id[event_id], post_id: nil) })
  end

  # #13。participations は取り消した申し込みの行
  def self.applications_revoked(events:, participations:)
    by_id = events.index_by(&:id)
    create_all(participations.map do |participation|
      event_row("event_application_revoked", participation.user_id, by_id[participation.event_id], post_id: nil)
    end)
  end

  # #14
  def self.join_requested(group:, user:)
    create_all([ row("group_join_requested", group.owner_id, actor_id: user.id, group_id: group.id,
                                                              subject_text: group.name) ])
  end

  # #15
  def self.join_approved(group:, user_ids:)
    create_all(user_ids.map { |user_id| row("group_join_approved", user_id, group_id: group.id, subject_text: group.name) })
  end

  # #16。グループは消えるので group_id は入れない（入れると連鎖で消える）。管理者と承認待ちの人には作らない
  def self.group_deleted(group:)
    members = GroupMembership.where(group_id: group.id, status: "member").where.not(user_id: group.owner_id)
    create_all(members.pluck(:user_id).map { |user_id| row("group_deleted", user_id, subject_text: group.name) })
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

  # [ event_id, user_id ] の並び。参加もキャンセル待ちも
  def self.applications(events)
    EventParticipation.where(event_id: events.map(&:id)).pluck(:event_id, :user_id)
  end

  # 題名は、呼んだときのもの（変更なら、変更のあと）
  def self.event_row(type, recipient_id, event, actor_id: nil, post_id: event.post_id)
    row(type, recipient_id, actor_id: actor_id, post_id: post_id, subject_text: event.title)
  end

  # insert_all! は、どの行も同じキーでないと入らない
  def self.row(type, recipient_id, subject_text:, actor_id: nil, post_id: nil, group_id: nil)
    { recipient_id: recipient_id, actor_id: actor_id, notification_type: type, post_id: post_id,
      group_id: group_id, subject_text: subject_text, created_at: Time.current }
  end

  # dedupe_key のない通知だけ。した人（actor_id）が相手と同じ行は作らない。
  # 相手の id の順に作り、同時に作る処理どうしが待ち合わないようにする（同じ相手の行は、もとの順）
  def self.create_all(rows)
    rows.reject { |attributes| attributes[:recipient_id] == attributes[:actor_id] }
        .each_with_index.sort_by { |attributes, index| [ attributes[:recipient_id], index ] }
        .map(&:first)
        .each_slice(BATCH_SIZE) { |batch| Notification.insert_all!(batch) }
  end
  private_class_method :recipient_can_see?, :create, :excerpt, :applications, :event_row, :row, :create_all
end
