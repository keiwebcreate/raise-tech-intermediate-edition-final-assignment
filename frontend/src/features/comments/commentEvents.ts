import { getCurrentScope, onScopeDispose } from 'vue'

// 消されていたコメントを、開いているコメント欄へ知らせる
export type CommentEvent = { type: 'gone'; id: number }

type Listener = (event: CommentEvent) => void

const listeners = new Set<Listener>()

export function emitCommentEvent(event: CommentEvent) {
  for (const listener of listeners) listener(event)
}

// 画面（コンポーネント）の中で呼ぶと、画面を離れたら自動で聞くのをやめる
export function onCommentEvent(listener: Listener) {
  listeners.add(listener)
  if (getCurrentScope()) onScopeDispose(() => listeners.delete(listener))
}
