import { computed, ref, shallowRef } from 'vue'

import { toApiError, type ApiError } from '@/shared/api/errors'

// サーバーの一覧の返事の形（detailed-design.md 2.6）
// headCursor（一覧の一番上の位置）は、タイムラインの返事だけに付く
export type CursorPage<T> = { items: T[]; nextCursor: string | null; headCursor?: string | null }

// 一覧の読み込み・続き・失敗。あとから始めた読み込みがあれば、古い返事は捨てる。
// keyOf を渡すと、続きのうち、もう一覧にあるものは足さない（読んでいる間に並びが動く一覧のため）
export function useCursorList<T>(
  fetchPage: (cursor: string | null) => Promise<CursorPage<T>>,
  keyOf?: (item: T) => unknown,
) {
  const items = shallowRef<T[]>([])
  const status = ref<'idle' | 'loading' | 'ready' | 'failed'>('idle')
  const error = shallowRef<ApiError | null>(null) // 最初の読み込みの失敗
  const loadingMore = ref(false)
  const moreError = shallowRef<ApiError | null>(null) // 続きの読み込みの失敗（一覧は残す）
  const nextCursor = ref<string | null>(null)
  const headCursor = ref<string | null>(null) // 最初の読み込みのときだけ入る
  const hasMore = computed(() => nextCursor.value !== null)

  let generation = 0 // 何回目の読み込みか

  function clear() {
    generation += 1
    items.value = []
    nextCursor.value = null
    headCursor.value = null
    error.value = null
    moreError.value = null
    loadingMore.value = false
  }

  function reset() {
    clear()
    status.value = 'idle'
  }

  // 返事が届いた時点の一覧と比べる
  function unseen(page: T[]): T[] {
    if (!keyOf) return page
    const shown = new Set(items.value.map(keyOf))
    return page.filter((item) => !shown.has(keyOf(item)))
  }

  async function load() {
    clear()
    const current = generation
    status.value = 'loading'
    try {
      const page = await fetchPage(null)
      if (current !== generation) return
      items.value = page.items
      nextCursor.value = page.nextCursor
      headCursor.value = page.headCursor ?? null
      status.value = 'ready'
    } catch (failure) {
      if (current !== generation) return
      error.value = toApiError(failure)
      status.value = 'failed'
    }
  }

  async function loadMore() {
    if (nextCursor.value === null || loadingMore.value) return
    const current = generation
    loadingMore.value = true
    moreError.value = null
    try {
      const page = await fetchPage(nextCursor.value)
      if (current !== generation) return
      items.value = [...items.value, ...unseen(page.items)]
      nextCursor.value = page.nextCursor
    } catch (failure) {
      if (current !== generation) return
      moreError.value = toApiError(failure)
    } finally {
      if (current === generation) loadingMore.value = false
    }
  }

  return {
    items,
    status,
    error,
    loadingMore,
    moreError,
    hasMore,
    headCursor,
    load,
    loadMore,
    reset,
  }
}
