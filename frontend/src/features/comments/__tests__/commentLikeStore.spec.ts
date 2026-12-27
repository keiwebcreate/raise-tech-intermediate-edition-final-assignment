import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { effectScope, type EffectScope } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useAuthStore } from '@/features/auth/authStore'
import { ApiError, NETWORK_ERROR_MESSAGE } from '@/shared/api/errors'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { me } from '../../../shared/__tests__/mountScreen'
import { onCommentEvent, type CommentEvent } from '../commentEvents'
import { useCommentLikeStore } from '../commentLikeStore'
import * as commentsApi from '../commentsApi'
import { comment } from './fixtures'

vi.mock('../commentsApi')

const likeComment = vi.mocked(commentsApi.likeComment)
const unlikeComment = vi.mocked(commentsApi.unlikeComment)

describe('commentLikeStore（コメントのいいねの状態をそろえる係）', () => {
  let scope: EffectScope
  let events: CommentEvent[]

  beforeEach(() => {
    vi.resetAllMocks()
    setActivePinia(createPinia())
    useAuthStore().user = me
    events = []
    scope = effectScope()
    scope.run(() => onCommentEvent((event) => events.push(event)))
    likeComment.mockResolvedValue({ liked: true, likeCount: 3 })
    unlikeComment.mockResolvedValue({ liked: false, likeCount: 2 })
  })
  afterEach(() => scope.stop())

  it('押すたびに、いいねと取り消しを送る', async () => {
    const store = useCommentLikeStore()
    const target = comment({ id: 7, likeCount: 2 })

    store.toggle(target)
    expect(store.isLiked(target)).toBe(true)
    expect(store.likeCount(target)).toBe(3)
    await flushPromises()
    store.toggle(target)
    await flushPromises()

    expect(likeComment).toHaveBeenCalledWith(7)
    expect(unlikeComment).toHaveBeenCalledWith(7)
    expect(store.isLiked(target)).toBe(false)
    expect(store.likeCount(target)).toBe(2)
  })

  it('読んだ値で上書きする', () => {
    const store = useCommentLikeStore()

    store.learn([comment({ liked: true, likeCount: 9 })], store.mark())

    expect(store.isLiked(comment())).toBe(true)
    expect(store.likeCount(comment())).toBe(9)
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
    likeComment.mockRejectedValue(error)
    const store = useCommentLikeStore()

    store.toggle(comment())
    await flushPromises()

    expect(store.isLiked(comment())).toBe(false)
    expect(store.likeCount(comment())).toBe(0)
    expect(useSnackbarStore().message).toBe(message)
    expect(events).toEqual([])
  })

  it('消されていたコメントは、サーバーの文言を出し、消えたことを1回知らせる', async () => {
    likeComment.mockRejectedValue(
      new ApiError(404, 'COMMENT_NOT_FOUND', 'このコメントは見つかりません'),
    )
    const store = useCommentLikeStore()

    store.toggle(comment({ id: 7 }))
    await flushPromises()

    expect(useSnackbarStore().message).toBe('このコメントは見つかりません')
    expect(events).toEqual([{ type: 'gone', id: 7 }])
  })

  it('別の人になったら空にして、遅れた返事は捨てる', async () => {
    let resolve!: (value: { liked: boolean; likeCount: number }) => void
    likeComment.mockReturnValue(new Promise((done) => (resolve = done)))
    const store = useCommentLikeStore()
    store.toggle(comment())

    useAuthStore().user = { ...me, id: 9 }
    resolve({ liked: true, likeCount: 3 })
    await flushPromises()

    expect(store.isLiked(comment())).toBe(false)
    expect(store.likeCount(comment())).toBe(0)
  })
})
