// 日時は API が UTC（ISO 8601）で返し、画面で日本時間にする
const TIME_ZONE = 'Asia/Tokyo'

const month = new Intl.DateTimeFormat('ja-JP', {
  year: 'numeric',
  month: 'long',
  timeZone: TIME_ZONE,
})

// 日本時間の年・月・日・時・分を取り出す。0時台を「24時」にしないように h23 にする
const parts = new Intl.DateTimeFormat('ja-JP', {
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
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
    hour: values.get('hour'),
    minute: values.get('minute'),
  }
}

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

// マウスを乗せたとき・投稿の詳細の日時。例：「2026年12月27日 14:05」
export function formatExact(iso: string): string {
  const then = japanTime(new Date(iso))
  return `${then.year}年${then.month}月${then.day}日 ${then.hour}:${then.minute}`
}
