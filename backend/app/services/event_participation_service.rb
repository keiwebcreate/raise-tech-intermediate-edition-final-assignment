# 申し込み・取り消し・繰り上げ・中止（event.md 4.3〜4.5・4.7、database-design.md 6章、detailed-design.md 5.2）。
# 確かめる順は 404 → もうそうなっていれば何もしない → 409 → 422（detailed-design.md 2.5）。
# 行のロックの順番は グループ → 投稿 → イベント → 申し込み。投稿の行は共有ロックする（通知の行が投稿を指すので、
# イベントを先にロックすると、投稿の編集・削除〈投稿 → イベント〉と待ち合う。database-design.md 6.1 の9）
class EventParticipationService
  def self.apply(event_id:, user:)
    with_locked_event(event_id, first: -> { check_group!(event_id, user) }) do |event, participations|
      next if participations.find_by(user_id: user.id) # もう申し込んでいる

      # 時刻はロックを取ったあとに読む（待っている間に締め切りを過ぎた人を入れない）
      raise ApiError.event_canceled if event.canceled_at
      raise ApiError.event_closed if event.closed?(Time.current)
      raise ApiError.host_cannot_apply if event.post.user_id == user.id

      seated = participations.where(status: "participating").count
      status = seated < event.capacity ? "participating" : "waiting"
      participations.create!(user: user, status: status)
      NotificationCreator.event_applied(event: event, user: user, status: status)
    end
  end

  def self.cancel(event_id:, user:)
    with_locked_event(event_id) do |event, participations|
      mine = participations.find_by(user_id: user.id) or next # 申し込んでいない
      raise ApiError.event_canceled if event.canceled_at
      raise ApiError.event_started if event.started?(Time.current)

      mine.destroy!
      if mine.status == "participating"
        NotificationCreator.participation_canceled(events: [ event ], user: user)
        promote!(event)
      end
    end
  end

  # グループの退会・メンバーを外すときに、その人の申し込みをまとめて取り消す（group.md 4.6・4.8）。
  # events は対象にするイベントの範囲。締め切りの前なら、空いた席は繰り上がる。
  # ★いちばん外側が READ COMMITTED のトランザクションの中から呼ぶ
  def self.withdraw_all(user:, events:)
    ids = events.applied_by(user, now: Time.current).pluck(:id)
    return if ids.empty?

    locked = lock_events(ids)
    # 自分の申し込みも、ロックを取ったあとに、まとめてロックして読む
    mine = EventParticipation.where(event_id: ids, user_id: user.id).lock.index_by(&:event_id)

    freed = locked.filter_map do |event|
      # ロックを待っている間に、中止・終了・取り消しになっていたら、何もしない
      next unless event.active?(Time.current)

      participation = mine[event.id] or next
      participation.destroy!
      event if participation.status == "participating" # 席が空いたイベント
    end
    NotificationCreator.participation_canceled(events: freed, user: user)
    freed.each { |event| promote!(event) }
  end

  # 承認制に変えるときに、member の行がない人（承認待ち・抜けた人も）の申し込みを取り消す（group.md 4.8）。
  # 中止していない、終わっていないイベントが対象（始まっているものも）。
  # ★グループの行を排他ロックした、READ COMMITTED のトランザクションの中から呼ぶ
  # （申し込みはグループの行を共有ロックするので、この間に、メンバーでない人の行は増えない）。
  # locked_posts は、呼ぶ側がロックした投稿 { id => Post }（グループの中のイベントの投稿を全部含むこと）
  def self.withdraw_non_members(group:, locked_posts: nil)
    members = GroupMembership.where(group_id: group.id, status: "member").select(:user_id)
    applications = EventParticipation.where.not(user_id: members)
    ids = Event.in_group(group).active(Time.current).where(id: applications.select(:event_id)).pluck(:id)
    return if ids.empty?

    # ロックを待っている間に、中止・終了になったイベントは、何もしない
    targets = lock_events(ids, posts: locked_posts).select { |event| event.active?(Time.current) }
    rows = applications.where(event_id: targets.map(&:id)).lock.to_a
    return if rows.empty?

    # ★1つのイベントの「参加」と「キャンセル待ち」を両方とも消してから繰り上げる
    # （先に繰り上げると、取り消すはずのキャンセル待ちの人が参加者になってしまう）。消すのは全部まとめて1回
    EventParticipation.where(id: rows.map(&:id)).delete_all
    seated_ids = rows.select { |row| row.status == "participating" }.to_set(&:event_id)
    NotificationCreator.applications_revoked(events: targets, participations: rows)
    targets.each { |event| promote!(event) if seated_ids.include?(event.id) }
  end

  # 中止（event.md 4.7）。開催者だけ。もう中止なら何もしない。
  # 申し込みの行は消さない（「終わったイベント」に出すため）
  def self.call_off(event_id:, host:)
    with_locked_event(event_id) do |event, _participations|
      raise ApiError.post_not_found unless event.post.user_id == host.id
      next if event.canceled_at

      now = Time.current
      raise ApiError.event_ended if event.ended?(now)

      event.update!(canceled_at: now)
      NotificationCreator.event_called_off(event: event)
    end
  end

  # 繰り上げ（event.md 4.5）。必ず、イベントの行をロックしたトランザクションの中から呼ぶ
  def self.promote!(event)
    return if event.canceled_at
    return if event.closed?(Time.current) # 締め切りのあとは繰り上げない（要件 6.1 #3）

    participations = event.event_participations.lock
    free = event.capacity - participations.where(status: "participating").count
    return if free <= 0

    promoted = participations.where(status: "waiting").applied_order.limit(free).to_a
    promoted.each { |participation| participation.update!(status: "participating") }
    NotificationCreator.event_promoted(event: event, user_ids: promoted.map(&:user_id))
  end

  # いくつものイベントは、id の小さい順にまとめてロックする（別の取り消しと待ち合わないように。database-design.md 6.1）。
  # 先に、そのイベントの投稿を id の小さい順に共有ロックする。JOIN したままロックしない（行の順番が決まらないため）
  # 投稿をもうロックしてあるときは posts に渡す
  def self.lock_events(ids, posts: nil)
    posts ||= Post.where(id: Event.where(id: ids).pluck(:post_id)).order(:id).lock("FOR SHARE").index_by(&:id)
    Event.where(id: ids).order(:id).lock.to_a.each { |event| event.association(:post).target = posts[event.post_id] }
  end

  # イベントの行をロックして、申し込みは「いつも」ロック付きで読む。
  # first は、イベントの行をロックする前に、同じトランザクションの中で行うこと（ロックの順番のため）。
  # ★いちばん外側で呼ぶ（ほかのトランザクションの中から呼ぶと TransactionIsolationError）。
  # MySQL の初期の REPEATABLE READ だと、申し込みがまだない別々のイベントへ同時に申し込むと、
  # 行と行のすき間のロックを待ち合ってデッドロックになる
  def self.with_locked_event(event_id, first: nil)
    EventParticipation.transaction(isolation: :read_committed) do
      first&.call
      post = lock_post(event_id)
      event = Event.lock.find_by(id: event_id) or raise ApiError.post_not_found
      event.association(:post).target = post # あとで読み直さない
      yield event, event.event_participations.lock
    end
  end

  # イベントの行より先に、投稿の行を共有ロックする。中身は本人の確認に使うだけで、見せる相手の確かめは
  # 呼ぶ側（コントローラーと check_group!）が済ませているので、ここは visible_to を通さない
  def self.lock_post(event_id)
    post_id = Event.where(id: event_id).pick(:post_id)
    Post.lock("FOR SHARE").find_by(id: post_id) or raise ApiError.post_not_found
  end

  # グループの投稿のイベントは、グループの行を共有ロックしてから、見てよいかを確かめ直す。
  # コントローラーの確かめのあとに退会した人を申し込ませない（退会は同じ行を排他ロックする）。
  # 誰でも入れるグループでもロックする（参加方法の変更と順番にするため）。クエリキャッシュは使わない
  def self.check_group!(event_id, user)
    Post.uncached do
      post_id, group_id = Post.joins(:event).where(events: { id: event_id }).pick(:id, :group_id)
      raise ApiError.post_not_found unless post_id
      next unless group_id

      Group.lock("FOR SHARE").find_by(id: group_id)
      raise ApiError.post_not_found unless Post.visible_to(user).exists?(id: post_id)
    end
  end
  private_class_method :lock_events, :with_locked_event, :lock_post, :check_group!
end
