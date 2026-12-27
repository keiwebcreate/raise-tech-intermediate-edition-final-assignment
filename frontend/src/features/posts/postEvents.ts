import { getCurrentScope, onScopeDispose } from 'vue'

import type { Post } from './postsApi'

// 投稿を作った・直した・消したことを、開いている画面（タイムライン・詳細）へ知らせる
export type PostEvent =
  | { type: 'created'; post: Post }
  | { type: 'updated'; post: Post }
  | { type: 'deleted'; id: number }

type Listener = (event: PostEvent) => void

const listeners = new Set<Listener>()

export function emitPostEvent(event: PostEvent) {
  for (const listener of [...listeners]) listener(event)
}

// 画面（コンポーネント）の中で呼ぶと、画面を離れたら自動で聞くのをやめる
export function onPostEvent(listener: Listener) {
  listeners.add(listener)
  if (getCurrentScope()) onScopeDispose(() => listeners.delete(listener))
}
