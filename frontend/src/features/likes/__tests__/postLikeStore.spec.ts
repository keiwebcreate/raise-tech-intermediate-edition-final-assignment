import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { EffectScope } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useAuthStore } from '@/features/auth/authStore'
import { post } from '@/features/posts/__tests__/fixtures'
import { collectPostEvents } from '@/features/posts/__tests__/mountPosts'
import type { PostEvent } from '@/features/posts/postEvents'
import { ApiError, NETWORK_ERROR_MESSAGE } from '@/shared/api/errors'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { me } from '../../../shared/__tests__/mountScreen'
import * as likeApi from '../likeApi'
import { usePostLikeStore } from '../postLikeStore'

vi.mock('../likeApi')

const likePost = vi.mocked(likeApi.likePost)
const unlikePost = vi.mocked(likeApi.unlikePost)

describe('postLikeStore（投稿のいいねの状態をそろえる係）', () => {
  let scope: EffectScope
  let events: PostEvent[]

  beforeEach(() => {
    vi.resetAllMocks()
    setActivePinia(createPinia())
    useAuthStore().user = me
    ;({ scope, events } = collectPostEvents())
    likePost.mockResolvedValue({ liked: true, likeCount: 3 })
    unlikePost.mockResolvedValue({ liked: false, likeCount: 2 })
  })
  afterEach(() => scope.stop())

  it('覚えていなければ、投稿の値', () => {
    const store = usePostLikeStore()
    const target = post({ liked: true, likeCount: 2 })

    expect(store.isLiked(target)).toBe(true)
    expect(store.likeCount(target)).toBe(2)
  })

  it('押すたびに、いいねと取り消しを送る', async () => {
    const store = usePostLikeStore()
    const target = post({ id: 7, likeCount: 2 })

    store.toggle(target)
    expect(store.isLiked(target)).toBe(true)
    expect(store.likeCount(target)).toBe(3)
    await flushPromises()
    store.toggle(target)
    await flushPromises()

    expect(likePost).toHaveBeenCalledWith(7)
    expect(unlikePost).toHaveBeenCalledWith(7)
    expect(store.isLiked(target)).toBe(false)
    expect(store.likeCount(target)).toBe(2)
  })

  it('読んだ値で上書きする', () => {
    const store = usePostLikeStore()

    store.learn([post({ liked: true, likeCount: 9 })], store.mark())

    expect(store.isLiked(post())).toBe(true)
    expect(store.likeCount(post())).toBe(9)
  })

  it.each([
    [new ApiError(500, 'INTERNAL_ERROR', NETWORK_ERROR_MESSAGE), 'いいねに失敗しました'],
    [new ApiError(null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE), 'いいねに失敗しました'],
    [new ApiError(429, 'TOO_MANY_REQUESTS', '時間をおいてください'), 'いいねに失敗しました'],
    [
      new ApiError(409, 'USER_CHANGED', 'ページを読み込み直してください'),
      'ページを読み込み直してください',
    ],
  ])('失敗（%o）は元に戻してメッセージを出す', async (error, message) => {
    likePost.mockRejectedValue(error)
    const store = usePostLikeStore()

    store.toggle(post())
    await flushPromises()

    expect(store.isLiked(post())).toBe(false)
    expect(store.likeCount(post())).toBe(0)
    expect(useSnackbarStore().message).toBe(message)
    expect(events).toEqual([])
  })

  it('消されていた投稿は、サーバーの文言を出し、消えたことを1回知らせる', async () => {
    likePost.mockRejectedValue(new ApiError(404, 'POST_NOT_FOUND', 'この投稿は見つかりません'))
    const store = usePostLikeStore()

    store.toggle(post({ id: 7 }))
    await flushPromises()

    expect(useSnackbarStore().message).toBe('この投稿は見つかりません')
    expect(events).toEqual([{ type: 'deleted', id: 7 }])
  })

  it('別の人になったら空にして、遅れた返事は捨てる', async () => {
    let resolve!: (value: likeApi.LikeResult) => void
    likePost.mockReturnValue(new Promise((done) => (resolve = done)))
    const store = usePostLikeStore()
    store.toggle(post())

    useAuthStore().user = { ...me, id: 9 }
    resolve({ liked: true, likeCount: 3 })
    await flushPromises()

    expect(store.isLiked(post())).toBe(false)
    expect(store.likeCount(post())).toBe(0)
  })
})
