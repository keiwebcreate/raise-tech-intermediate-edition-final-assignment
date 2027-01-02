# イベント（event.md 3章・3.1、database-design.md 3.8）。イベントの投稿と1対1で、説明は投稿の本文
class Event < ApplicationRecord
  TITLE_MAX_LENGTH = 50
  VENUE_MAX_LENGTH = 100
  ONLINE_URL_MAX_LENGTH = 500
  LOCATION_TYPES = %w[venue online].freeze
  CAPACITY_RANGE = (2..100)
  # https:// のあとに、ホストの文字が1つは要る。空白と制御文字は入れない（N-33）
  ONLINE_URL_FORMAT = %r{\Ahttps://[^[:space:][:cntrl:]/?#]+[^[:space:][:cntrl:]]*\z}
  MINUTE_STEP = 5
  MAX_DURATION = 7.days

  DEADLINE_MESSAGE = "締め切りは今より後で、開始日時までにしてください"

  belongs_to :post, inverse_of: :event
  # 行は、イベントを消すと DB の連鎖削除で消える
  has_many :event_participations

  # グループの中のイベント
  scope :in_group, ->(group) { joins(:post).where(posts: { group_id: group.id }) }

  normalizes :title, :venue, :online_url, with: ->(value) { User.trim(value) }

  # 1つの項目には最初の誤りだけが返るので、確かめる順に書く
  validate :check_title
  validate :check_starts_at
  validate :check_ends_at
  enum :location_type, LOCATION_TYPES.index_with(&:itself),
       scopes: false, instance_methods: false,
       validate: { message: "会場かオンラインを選んでください" }
  validate :check_location
  validate :check_capacity
  validate :check_deadline_at

  # 中止しておらず、まだ終わっていないイベント（始まっているものも）
  def self.active(now)
    where(canceled_at: nil).where(arel_table[:ends_at].gt(now))
  end

  # その人の申し込み（参加・キャンセル待ち）がある、上のイベント。
  # 承認制のグループを退会すると取り消しになるのは、これ
  def self.applied_by(user, now:)
    active(now).where(id: EventParticipation.where(user_id: user.id).select(:event_id))
  end

  # 見るときの状態（event.md 3.1 の順）。participant_count は参加者の数
  def status_at(now, participant_count)
    return "canceled" if canceled_at
    return "ended" if ended?(now)
    return "ongoing" if started?(now)
    return "closed" if closed?(now)

    participant_count >= capacity ? "full" : "open"
  end

  # ちょうどの時刻は「過ぎた」とみなす
  def closed?(now)
    deadline_at <= now
  end

  def started?(now)
    starts_at <= now
  end

  def ended?(now)
    ends_at <= now
  end

  # 中止しておらず、まだ終わっていない（上の scope の active と同じ決まり）
  def active?(now)
    canceled_at.nil? && !ended?(now)
  end

  private

  def check_title
    if title.blank?
      errors.add(:title, "題名を入力してください")
    elsif title.length > TITLE_MAX_LENGTH
      errors.add(:title, "題名は50文字以内で入力してください")
    end
  end

  # 値を変えたときだけ確かめる（過ぎたイベントの、ほかの項目を直せるように）
  def check_starts_at
    return errors.add(:starts_at, "開始日時を入力してください") if starts_at.nil?
    return unless will_save_change_to_starts_at?

    if starts_at <= Time.current
      errors.add(:starts_at, "開始日時は今より後にしてください")
    elsif starts_at > 1.year.from_now
      errors.add(:starts_at, "開始日時は1年以内にしてください")
    elsif !on_minute_step?(starts_at)
      errors.add(:starts_at, "開始日時は5分きざみにしてください")
    end
  end

  def on_minute_step?(time)
    (time.min % MINUTE_STEP).zero? && time.sec.zero? && time.usec.zero?
  end

  def check_ends_at
    return errors.add(:ends_at, "終了日時を入力してください") if ends_at.nil?
    return if starts_at.nil?

    if ends_at <= starts_at
      errors.add(:ends_at, "終了日時は開始日時より後にしてください")
    elsif ends_at > starts_at + MAX_DURATION
      errors.add(:ends_at, "終了日時は開始から7日以内にしてください")
    end
  end

  # 使わないほう（会場のときの URL など）は確かめない
  def check_location
    case location_type
    when "venue" then check_venue
    when "online" then check_online_url
    end
  end

  def check_venue
    if venue.blank?
      errors.add(:venue, "会場を入力してください")
    elsif venue.length > VENUE_MAX_LENGTH
      errors.add(:venue, "会場は100文字以内で入力してください")
    end
  end

  def check_online_url
    if !ONLINE_URL_FORMAT.match?(online_url.to_s)
      errors.add(:online_url, "https:// で始まる URL を入力してください")
    elsif online_url.length > ONLINE_URL_MAX_LENGTH
      errors.add(:online_url, "URL は500文字以内で入力してください")
    end
  end

  def check_capacity
    return if capacity && CAPACITY_RANGE.cover?(capacity)

    errors.add(:capacity, "定員は2〜100人で入力してください")
  end

  # 開始まで（いつも）・今より後（値を変えたときだけ）
  def check_deadline_at
    return errors.add(:deadline_at, "締め切りを入力してください") if deadline_at.nil?

    after_start = !starts_at.nil? && deadline_at > starts_at
    past = will_save_change_to_deadline_at? && deadline_at <= Time.current
    errors.add(:deadline_at, DEADLINE_MESSAGE) if after_start || past
  end
end
