import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { EffectScope } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useAuthStore } from '@/features/auth/authStore'
import { post } from '@/features/posts/__tests__/fixtures'
import { collectPostEvents } from '@/features/posts/__tests__/mountPosts'
import { deferred } from '@/features/posts/__tests__/postPlaceHelpers'
import type { PostEvent } from '@/features/posts/postEvents'
import { ApiError } from '@/shared/api/errors'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { me } from '../../../shared/__tests__/mountScreen'
import * as repostsApi from '../repostsApi'
import { useRepostStore } from '../repostStore'

vi.mock('../repostsApi')
const put = vi.mocked(repostsApi.repostPost)
const remove = vi.mocked(repostsApi.unrepostPost)

describe('repostStore', () => {
  let scope: EffectScope
  let events: PostEvent[]
  beforeEach(() => {
    vi.resetAllMocks()
    setActivePinia(createPinia())
    useAuthStore().user = me
    ;({ scope, events } = collectPostEvents())
    put.mockResolvedValue({ reposted: true, repostCount: 3 })
    remove.mockResolvedValue({ reposted: false, repostCount: 2 })
  })
  afterEach(() => scope.stop())

  it('覚えていなければ投稿の値を使う', () => {
    const store = useRepostStore()
    const target = post({ reposted: true, repostCount: 8 })
    expect(store.isReposted(target)).toBe(true)
    expect(store.repostCount(target)).toBe(8)
  })

  it('押すとすぐ変わり、返事の数に合わせ、取り消しも元の投稿へ送る', async () => {
    const pending = deferred<repostsApi.RepostResult>()
    put.mockReturnValueOnce(pending.promise)
    const store = useRepostStore()
    const target = post({ id: 7, repostCount: 2 })
    store.toggle(target)
    expect(store.isReposted(target)).toBe(true)
    expect(store.repostCount(target)).toBe(3)
    expect(put).toHaveBeenCalledExactlyOnceWith(7)
    pending.resolve({ reposted: true, repostCount: 12 })
    await flushPromises()
    expect(store.repostCount(target)).toBe(12)
    store.toggle(target)
    expect(store.isReposted(target)).toBe(false)
    expect(store.repostCount(target)).toBe(11)
    await flushPromises()
    expect(remove).toHaveBeenCalledExactlyOnceWith(7)
    expect(store.repostCount(target)).toBe(2)
  })

  it('読んだ値で上書きする', () => {
    const store = useRepostStore()
    store.learn([post({ reposted: true, repostCount: 9 })], store.mark())
    expect(store.isReposted(post())).toBe(true)
    expect(store.repostCount(post())).toBe(9)
    store.learn([post()], store.mark())
    expect(store.isReposted(post())).toBe(false)
    expect(store.repostCount(post())).toBe(0)
  })

  it.each(['送信中', '成功後'] as const)(
    '読み始めたあとに押した分を古い返事で上書きしない：%s',
    async (when) => {
      const pending = deferred<repostsApi.RepostResult>()
      put.mockReturnValueOnce(pending.promise)
      const store = useRepostStore()
      const mark = store.mark()
      store.toggle(post())
      if (when === '成功後') {
        pending.resolve({ reposted: true, repostCount: 4 })
        await flushPromises()
      }
      store.learn([post()], mark)
      expect(store.isReposted(post())).toBe(true)
      expect(store.repostCount(post())).toBe(when === '成功後' ? 4 : 1)
      if (when === '送信中') pending.resolve({ reposted: true, repostCount: 4 })
      await flushPromises()
    },
  )

  it.each([2, 3, 4])('返事の前に合計%i回押しても、必要な送信だけを直列に行う', async (times) => {
    const pending = deferred<repostsApi.RepostResult>()
    const cancel = deferred<repostsApi.RepostResult>()
    put.mockReturnValueOnce(pending.promise)
    remove.mockReturnValueOnce(cancel.promise)
    const store = useRepostStore()
    for (let index = 0; index < times; index += 1) store.toggle(post())
    expect(put).toHaveBeenCalledTimes(1)
    expect(remove).not.toHaveBeenCalled()
    expect(store.isReposted(post())).toBe(times % 2 === 1)
    pending.resolve({ reposted: true, repostCount: 3 })
    await flushPromises()
    expect(remove).toHaveBeenCalledTimes(times % 2 === 0 ? 1 : 0)
    cancel.resolve({ reposted: false, repostCount: 2 })
    await flushPromises()
    expect(put).toHaveBeenCalledTimes(1)
    expect(store.repostCount(post())).toBe(times % 2 === 1 ? 3 : 2)
  })

  const failures = [
    {
      error: new ApiError(409, 'REPOST_NOT_ALLOWED', 'メンバー限定の投稿はリポストできません'),
      message: 'メンバー限定の投稿はリポストできません',
      deleted: false,
    },
    {
      error: new ApiError(404, 'POST_NOT_FOUND', 'この投稿は見つかりません'),
      message: 'この投稿は見つかりません',
      deleted: true,
    },
    {
      error: new ApiError(409, 'USER_CHANGED', 'ページを読み込み直してください'),
      message: 'ページを読み込み直してください',
      deleted: false,
    },
    {
      error: new ApiError(500, 'INTERNAL_ERROR', 'サーバーの失敗'),
      message: 'リポストに失敗しました',
      deleted: false,
    },
    {
      error: new ApiError(null, 'NETWORK_ERROR', '通信の失敗'),
      message: 'リポストに失敗しました',
      deleted: false,
    },
    {
      error: new ApiError(429, 'TOO_MANY_REQUESTS', '時間をおいてください'),
      message: 'リポストに失敗しました',
      deleted: false,
    },
    { error: new Error('予期しない失敗'), message: 'リポストに失敗しました', deleted: false },
  ]
  it.each(
    failures.flatMap((failure) =>
      [false, true].flatMap((reposted) =>
        [1, 2, 3].map((clicks) => ({ ...failure, reposted, clicks })),
      ),
    ),
  )(
    '$error、開始=$reposted、$clicks回押す：戻す・文・知らせ1回・自動再送なし',
    async ({ error, message, deleted, reposted, clicks }) => {
      const pending = deferred<repostsApi.RepostResult>()
      ;(reposted ? remove : put).mockReturnValueOnce(pending.promise)
      const target = post({ id: 7, reposted, repostCount: 5, canRepost: true })
      const store = useRepostStore()
      for (let index = 0; index < clicks; index += 1) store.toggle(target)
      pending.reject(error)
      await flushPromises()
      await flushPromises()
      expect(store.isReposted(target)).toBe(reposted)
      expect(store.repostCount(target)).toBe(5)
      expect(useSnackbarStore().message).toBe(message)
      expect(events).toEqual(deleted ? [{ type: 'deleted', id: 7 }] : [])
      expect(put).toHaveBeenCalledTimes(reposted ? 0 : 1)
      expect(remove).toHaveBeenCalledTimes(reposted ? 1 : 0)
      expect(target.canRepost).toBe(true)
    },
  )

  it('最初の成功のあと取り消しが失敗したら、最後に届いた状態へ戻す', async () => {
    const pending = deferred<repostsApi.RepostResult>()
    put.mockReturnValueOnce(pending.promise)
    remove.mockRejectedValueOnce(new Error('失敗'))
    const store = useRepostStore()
    store.toggle(post())
    store.toggle(post())
    pending.resolve({ reposted: true, repostCount: 8 })
    await flushPromises()
    expect(store.isReposted(post())).toBe(true)
    expect(store.repostCount(post())).toBe(8)
    expect(put).toHaveBeenCalledTimes(1)
    expect(remove).toHaveBeenCalledTimes(1)
  })

  it.each(['別人', 'ログアウト'] as const)(
    '利用者が%sになったら空にし、古い成功・古い一覧を捨てる',
    async (next) => {
      const pending = deferred<repostsApi.RepostResult>()
      put.mockReturnValueOnce(pending.promise)
      const store = useRepostStore()
      const mark = store.mark()
      store.learn([post({ id: 2, reposted: true, repostCount: 9 })], mark)
      store.toggle(post())
      store.toggle(post())
      useAuthStore().user = next === '別人' ? { ...me, id: 9 } : null
      pending.resolve({ reposted: true, repostCount: 20 })
      store.learn([post({ reposted: true, repostCount: 20 })], mark)
      await flushPromises()
      expect(store.isReposted(post())).toBe(false)
      expect(store.repostCount(post())).toBe(0)
      expect(store.isReposted(post({ id: 2 }))).toBe(false)
      expect(remove).not.toHaveBeenCalled()
    },
  )

  it('別人になったあと届く404は通知も削除の知らせも出さない', async () => {
    const pending = deferred<repostsApi.RepostResult>()
    put.mockReturnValueOnce(pending.promise)
    const store = useRepostStore()
    store.toggle(post())
    useAuthStore().user = { ...me, id: 9 }
    pending.reject(new ApiError(404, 'POST_NOT_FOUND', 'この投稿は見つかりません'))
    await flushPromises()
    expect(useSnackbarStore().message).toBe('')
    expect(events).toEqual([])
    expect(store.isReposted(post())).toBe(false)
  })
})
