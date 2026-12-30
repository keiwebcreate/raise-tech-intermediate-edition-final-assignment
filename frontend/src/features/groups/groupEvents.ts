import { getCurrentScope, onScopeDispose } from 'vue'

// 投稿の画面（M-01）で「このグループには投稿できません」と断られたことを、
// 後ろで開いているグループのページへ知らせる（形は posts/postEvents.ts と同じ）
type Listener = (id: number) => void

const listeners = new Set<Listener>()

export function emitGroupRefused(id: number) {
  for (const listener of listeners) listener(id)
}

// 画面（コンポーネント）の中で呼ぶと、画面を離れたら自動で聞くのをやめる
export function onGroupRefused(listener: Listener) {
  listeners.add(listener)
  if (getCurrentScope()) onScopeDispose(() => listeners.delete(listener))
}
