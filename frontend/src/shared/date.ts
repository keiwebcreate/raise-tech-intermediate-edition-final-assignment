// 日時は API が UTC（ISO 8601）で返し、画面で日本時間にする
const TIME_ZONE = 'Asia/Tokyo'

const month = new Intl.DateTimeFormat('ja-JP', {
  year: 'numeric',
  month: 'long',
  timeZone: TIME_ZONE,
})

// 日本時間の年・月・日・曜日・時・分を取り出す。0時台を「24時」にしないように h23 にする
const parts = new Intl.DateTimeFormat('ja-JP', {
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: TIME_ZONE,
})

function japanTime(date: Date) {
  const values = new Map(parts.formatToParts(date).map((part) => [part.type, part.value]))
  return {
    year: values.get('year'),
    month: values.get('month'),
    day: values.get('day'),
    weekday: values.get('weekday'),
    hour: values.get('hour'),
    minute: values.get('minute'),
  }
}

type JapanTime = ReturnType<typeof japanTime>

// 入力欄の値（日本時間）。例：{ date: '2027-01-10', hour: '14', minute: '00' }
export function toJapanFields(iso: string) {
  const { year, month, day, hour = '', minute = '' } = japanTime(new Date(iso))
  const two = (value = '') => value.padStart(2, '0')
  return { date: `${year}-${two(month)}-${two(day)}`, hour, minute }
}

// イベントの日時の部品。例：「1月10日（日）」と「8:05」（時は頭に 0 を付けない）
const eventDay = ({ month, day, weekday }: JapanTime) => `${month}月${day}日（${weekday}）`
const eventTime = ({ hour, minute }: JapanTime) => `${Number(hour)}:${minute}`

// 例：「2026年12月」
export function formatMonth(iso: string): string {
  return month.format(new Date(iso))
}

// 一覧の日時（features.md 2.3）：「たった今」「3分前」「2時間前」「12月20日」「2025年12月1日」
export function formatRelative(iso: string, now: Date = new Date()): string {
  const date = new Date(iso)
  const minutes = Math.floor((now.getTime() - date.getTime()) / 60_000)
  if (minutes < 1) return 'たった今' // 端末の時計が遅れていると、未来になることがある
  if (minutes < 60) return `${minutes}分前`
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}時間前`

  const then = japanTime(date)
  const day = `${then.month}月${then.day}日`
  return then.year === japanTime(now).year ? day : `${then.year}年${day}`
}

// 下書きを保存した時刻：「12:30 に保存」「12月28日 21:05 に保存」「2025年12月28日 21:05 に保存」。
// 日本時間で見て、今日でなければ日付を、年が違えば年も付ける
export function formatSavedAt(iso: string, now: Date = new Date()): string {
  const saved = japanTime(new Date(iso))
  const today = japanTime(now)
  const sameYear = saved.year === today.year
  const sameDay = sameYear && saved.month === today.month && saved.day === today.day
  const year = sameYear ? '' : `${saved.year}年`
  const day = sameDay ? '' : `${year}${saved.month}月${saved.day}日 `
  return `${day}${saved.hour}:${saved.minute} に保存`
}

// イベントの開始の日時。例：「2027年1月10日（日）14:00」
export function formatEventStart(startsAt: string): string {
  const start = japanTime(new Date(startsAt))
  return `${start.year}年${eventDay(start)}${eventTime(start)}`
}

// イベントの日時（features.md 2.3）。例：「2027年1月10日（日）14:00〜16:00」。
// 終わりが別の日なら日付も、年が違うなら年も付ける
export function formatEventPeriod(startsAt: string, endsAt: string): string {
  const start = japanTime(new Date(startsAt))
  const end = japanTime(new Date(endsAt))
  const from = formatEventStart(startsAt)
  const sameDay = start.year === end.year && start.month === end.month && start.day === end.day
  if (sameDay) return `${from}〜${eventTime(end)}`
  const year = start.year === end.year ? '' : `${end.year}年`
  return `${from}〜${year}${eventDay(end)}${eventTime(end)}`
}

// 申し込みの締め切り。年は、開始と違うときだけ。例：「1月9日（土）23:55」
export function formatDeadline(deadlineAt: string, startsAt: string): string {
  const deadline = japanTime(new Date(deadlineAt))
  const year = deadline.year === japanTime(new Date(startsAt)).year ? '' : `${deadline.year}年`
  return `${year}${eventDay(deadline)}${eventTime(deadline)}`
}

// マウスを乗せたとき・投稿の詳細の日時。例：「2026年12月27日 14:05」
export function formatExact(iso: string): string {
  const then = japanTime(new Date(iso))
  return `${then.year}年${then.month}月${then.day}日 ${then.hour}:${then.minute}`
}
