import type { Post } from '@/features/posts/postsApi'
import { post, type PostValues } from '../../posts/__tests__/fixtures'
import { book } from '../../books/__tests__/fixtures'
import { eventSummary } from './fixtures'

export function eventPost(values: PostValues = {}): Post & { content: string } {
  return post({ type: 'event', book, event: eventSummary({ myRole: 'participating' }), ...values })
}

// 時計や待ち時間ではなく、テスト自身が返事の順を決める。
export function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((ok, ng) => {
    resolve = ok
    reject = ng
  })
  return { promise, resolve, reject }
}

export const eventPage = (items: Post[] = [], nextCursor: string | null = null) => ({
  items,
  nextCursor,
})
