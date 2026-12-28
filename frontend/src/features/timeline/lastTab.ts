import type { TimelineTab } from './timelineApi'

// 前に見ていたタブ（timeline.md 3章）。ブラウザに、利用者ごとに覚える。
// 使えないブラウザ（保存の禁止・容量切れ）では、覚えないだけで画面は開く
const key = (userId: number) => `hontomo:timeline-tab:${userId}`

export function readLastTab(userId: number): TimelineTab {
  try {
    const saved = localStorage.getItem(key(userId))
    return saved === 'following' || saved === 'groups' ? saved : 'all'
  } catch {
    return 'all'
  }
}

export function saveLastTab(userId: number, tab: TimelineTab) {
  try {
    localStorage.setItem(key(userId), tab)
  } catch {
    // 覚えられないだけ
  }
}
