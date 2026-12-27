import { reactive, type ShallowRef } from 'vue'

import { toApiError } from '@/shared/api/errors'
import { useSnackbarStore } from '@/shared/snackbarStore'
import type { CursorPage } from '@/shared/useCursorList'
import type { Comment } from './commentsApi'
import { addReplyPage, repliesOf, type CommentTree } from './commentState'

// 返信の並びを、開いた・読んでいる、の状態（一番上のコメントの id ごと）
export type Thread = {
  open: boolean
  status: 'idle' | 'loading' | 'ready' | 'failed'
  loadingMore: boolean
  moreFailed: boolean
}

export function useReplyThreads({
  tree,
  fetchPage,
  onGone,
  isAlive,
}: {
  tree: ShallowRef<CommentTree>
  fetchPage: (rootId: number, cursor: string | null) => Promise<CursorPage<Comment>>
  onGone: (rootId: number) => void // 一番上のコメントが消されていた
  isAlive: () => boolean // 画面を離れたあとに届いた返事は使わない
}) {
  const snackbar = useSnackbarStore()
  const threads = reactive(new Map<number, Thread>())

  function threadOf(rootId: number): Thread {
    if (!threads.has(rootId)) {
      threads.set(rootId, { open: false, status: 'idle', loadingMore: false, moreFailed: false })
    }
    return threads.get(rootId)!
  }

  async function read(rootId: number, cursor: string | null) {
    const page = await fetchPage(rootId, cursor)
    if (isAlive()) tree.value = addReplyPage(tree.value, rootId, page)
  }

  function handleGone(rootId: number, error: unknown): boolean {
    const failure = toApiError(error)
    if (failure.code !== 'COMMENT_NOT_FOUND') return false
    snackbar.show(failure.message)
    onGone(rootId)
    return true
  }

  async function load(rootId: number) {
    const thread = threadOf(rootId)
    thread.status = 'loading'
    try {
      await read(rootId, null)
      thread.status = 'ready'
    } catch (error) {
      if (isAlive() && !handleGone(rootId, error)) thread.status = 'failed'
    }
  }

  async function loadMore(rootId: number) {
    const thread = threadOf(rootId)
    const cursor = repliesOf(tree.value, rootId).nextCursor
    if (cursor === null || thread.loadingMore) return
    thread.loadingMore = true
    thread.moreFailed = false
    try {
      await read(rootId, cursor)
    } catch (error) {
      if (isAlive() && !handleGone(rootId, error)) thread.moreFailed = true
    } finally {
      thread.loadingMore = false
    }
  }

  // 開く。読むのは、初めて開いたときだけ
  function open(rootId: number) {
    const thread = threadOf(rootId)
    thread.open = true
    if (thread.status === 'idle') void load(rootId)
  }

  function toggle(rootId: number) {
    const thread = threadOf(rootId)
    if (thread.open) thread.open = false
    else open(rootId)
  }

  return { threads, open, toggle, load, loadMore }
}
