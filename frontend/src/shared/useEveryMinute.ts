import { onScopeDispose } from 'vue'

const INTERVAL = 60_000

// 画面が見えている間、60秒ごとと、タブが見えるようになったときに ask を呼ぶ。
// 隠れている間は呼ばない。スコープが終わったら止める
export function useEveryMinute(ask: () => void) {
  const askIfVisible = () => {
    if (!document.hidden) ask()
  }
  const timer = setInterval(askIfVisible, INTERVAL)
  document.addEventListener('visibilitychange', askIfVisible)
  onScopeDispose(() => {
    clearInterval(timer)
    document.removeEventListener('visibilitychange', askIfVisible)
  })
}
