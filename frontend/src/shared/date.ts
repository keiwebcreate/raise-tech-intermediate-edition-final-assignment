// 日時は API が UTC（ISO 8601）で返し、画面で日本時間にする
const month = new Intl.DateTimeFormat('ja-JP', {
  year: 'numeric',
  month: 'long',
  timeZone: 'Asia/Tokyo',
})

// 例：「2026年12月」
export function formatMonth(iso: string): string {
  return month.format(new Date(iso))
}
