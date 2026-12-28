# イベントの変更（event.md 4.6）。PostEditor が持ち、check（ロックの外）→ save!（ロックの中）の順に呼ぶ。
# 確かめる順は 404 → 409（中止 → 開始 → 定員）→ 422（detailed-design.md 2.5）
class EventChange
  INVALID_MESSAGE = "イベントの内容が正しくありません"

  # value は送られた event。nil は「送っていない」
  def initialize(value)
    @value = value
  end

  # 画像を写す前に確かめる。入力の誤りは post.errors に足す（post.validate は errors を消すので、そのあとに呼ぶ）。
  # ★ここで読んだ post と event には値を入れるだけで、保存しない
  def check(post)
    if post.post_type == "event"
      # 投稿を読んだあとに、同じ投稿が消されていることがある（入力の誤りではなく 404 にする）
      event = post.event or raise ApiError.post_not_found
    end
    # イベントの投稿は、本文だけの変更でも、中止と開始のあとは断る
    ensure_changeable(event) if event
    return if @value.nil?
    return post.errors.add(:event, INVALID_MESSAGE) unless event && @value.is_a?(Hash)

    assign(event, event.event_participations)
    EventInput.add_errors(post, event)
  end

  # post の行をロックしたトランザクションの中で呼ぶ（ロックの順は 投稿 → イベント → 申し込み）。
  # ★いちばん外側を READ COMMITTED にしておく（database-design.md 6.1 の6）。
  # ロックを取ってから確かめ直して保存し、項目が本当に変わったかを返す
  def save!(post)
    return false unless post.post_type == "event"

    event = Event.lock.find_by!(post_id: post.id)
    # 返事を作るときに、読み直さずにこの行を使う
    post.association(:event).target = event
    event.association(:post).target = post
    ensure_changeable(event)
    return false if @value.nil?

    assign(event, event.event_participations.lock)
    changed = event.has_changes_to_save?
    EventInput.add_errors(post, event)
    raise ActiveRecord::RecordInvalid, post if post.errors.any?

    # 確かめたばかりなので、もう一度は確かめない（確かめると、誤りが event. の付かない名前になる）
    event.save!(validate: false)
    notify_changes(event) # 繰り上げより先（待っていた人にも、変更を知らせる）
    EventParticipationService.promote!(event)
    changed
  end

  private

  # 日時か場所が本当に変わったときだけ知らせる（同じ値の送り直し・ほかの項目だけの変更では知らせない）
  def notify_changes(event)
    NotificationCreator.event_changed(
      event: event,
      time: %i[starts_at ends_at].any? { |name| event.saved_change_to_attribute?(name) },
      place: %i[location_type venue online_url].any? { |name| event.saved_change_to_attribute?(name) }
    )
  end

  # 時刻は、確かめるたびに読む（ロックを待っている間に開始した場合も断る）
  def ensure_changeable(event)
    raise ApiError.event_canceled if event.canceled_at
    raise ApiError.event_started if event.started?(Time.current)
  end

  # 送られた値を入れて、定員が今の参加者の数より少なくならないかを見る（2〜100の外は、あとで入力の誤りになる）。
  # participations は、保存のときだけロック付きにする
  # （★ロックの外でロック付きの読み取りをすると、申し込み・取り消しと待ち合ってデッドロックになる）
  def assign(event, participations)
    EventInput.assign(event, @value)
    return unless event.capacity

    # 参加者がいないときの 0 や負の数は、409 ではなく入力の誤り
    count = participations.where(status: "participating").count
    raise ApiError.capacity_below_participants(count) if count.positive? && event.capacity < count
  end
end
