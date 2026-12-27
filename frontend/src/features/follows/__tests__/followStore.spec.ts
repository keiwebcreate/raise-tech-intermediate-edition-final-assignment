import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { useAuthStore } from '@/features/auth/authStore'
import { ApiError, NETWORK_ERROR_MESSAGE } from '@/shared/api/errors'
import { useSnackbarStore } from '@/shared/snackbarStore'
import * as followApi from '../followApi'
import { useFollowStore } from '../followStore'
import { profile, user } from './fixtures'

vi.mock('../followApi')

const followUser = vi.mocked(followApi.followUser)
const unfollowUser = vi.mocked(followApi.unfollowUser)

// 返事を好きなときに返せる約束
function later<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((done, fail) => {
    resolve = done
    reject = fail
  })
  return { promise, resolve, reject }
}

const me = { id: 1, email: 'a@example.com', username: 'taro', displayName: 'たろう', iconUrl: null }

describe('followStore（フォローの状態をそろえる係）', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    setActivePinia(createPinia())
    useAuthStore().user = me
    followUser.mockResolvedValue({ following: true, followerCount: 35 })
    unfollowUser.mockResolvedValue({ following: false, followerCount: 34 })
  })

  it('覚えていなければ、渡された値', () => {
    const store = useFollowStore()

    expect(store.isFollowing(user({ following: true }))).toBe(true)
    expect(store.followerCount(profile())).toBe(34)
  })

  it('押したら、返事を待たずに変わる。人数も ＋1', async () => {
    const reply = later<followApi.FollowResult>()
    followUser.mockReturnValue(reply.promise)
    const store = useFollowStore()

    store.set(user(), true)

    expect(store.isFollowing(user())).toBe(true)
    expect(store.followerCount(profile())).toBe(35)
    expect(followUser).toHaveBeenCalledWith('hanako')

    reply.resolve({ following: true, followerCount: 40 })
    await flushPromises()
    expect(store.followerCount(profile())).toBe(40) // 返事の数に合わせる
  })

  it('解除は、人数が −1', () => {
    unfollowUser.mockReturnValue(later<followApi.FollowResult>().promise)
    const store = useFollowStore()

    store.set(user({ following: true }), false)

    expect(store.isFollowing(user({ following: true }))).toBe(false)
    expect(store.followerCount(profile({ following: true }))).toBe(33)
    expect(unfollowUser).toHaveBeenCalledWith('hanako')
  })

  it('送っている間に2回押すと、最後の状態になり、余分に送らない', async () => {
    const reply = later<followApi.FollowResult>()
    followUser.mockReturnValue(reply.promise)
    const store = useFollowStore()

    store.set(user(), true)
    store.set(user(), false)
    store.set(user(), true)
    reply.resolve({ following: true, followerCount: 35 })
    await flushPromises()

    expect(followUser).toHaveBeenCalledTimes(1)
    expect(unfollowUser).not.toHaveBeenCalled()
    expect(store.isFollowing(user())).toBe(true)
  })

  it('送っている間に押し戻すと、返事のあとでもう1回送る', async () => {
    const reply = later<followApi.FollowResult>()
    followUser.mockReturnValue(reply.promise)
    const store = useFollowStore()

    store.set(user(), true)
    store.set(user(), false)
    expect(unfollowUser).not.toHaveBeenCalled()
    reply.resolve({ following: true, followerCount: 35 })
    await flushPromises()

    expect(unfollowUser).toHaveBeenCalledTimes(1)
    expect(store.isFollowing(user())).toBe(false)
    expect(store.followerCount(profile())).toBe(34)
  })

  it.each([
    [
      new ApiError(404, 'USER_NOT_FOUND', 'このアカウントは存在しません'),
      'このアカウントは存在しません',
    ],
    [new ApiError(500, 'INTERNAL_ERROR', NETWORK_ERROR_MESSAGE), 'フォローに失敗しました'],
    [new ApiError(null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE), 'フォローに失敗しました'],
  ])('失敗（%o）は元に戻して「%s」', async (error, message) => {
    followUser.mockRejectedValue(error)
    const store = useFollowStore()

    store.set(user(), true)
    await flushPromises()

    expect(store.isFollowing(user())).toBe(false)
    expect(store.followerCount(profile())).toBe(34)
    expect(useSnackbarStore().message).toBe(message)
  })

  it('失敗したあとは、もう一度押せる', async () => {
    followUser.mockRejectedValueOnce(new ApiError(null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE))
    const store = useFollowStore()

    store.set(user(), true)
    await flushPromises()
    store.set(user(), true)
    await flushPromises()

    expect(followUser).toHaveBeenCalledTimes(2)
    expect(store.isFollowing(user())).toBe(true)
  })

  describe('読み直した値（mark と learn）', () => {
    it('新しく読んだ値で上書きする（人数も）', async () => {
      const store = useFollowStore()
      store.set(user(), true)
      await flushPromises()

      const mark = store.mark()
      store.learn([profile({ following: false, followerCount: 50 })], mark)

      expect(store.isFollowing(user({ following: true }))).toBe(false)
      expect(store.followerCount(profile())).toBe(50)
    })

    it('読み始めたあとに押された人は、上書きしない', async () => {
      const store = useFollowStore()
      const mark = store.mark()

      store.set(user(), true)
      await flushPromises()
      store.learn([user({ following: false })], mark)

      expect(store.isFollowing(user())).toBe(true)
    })

    it('送っている最中の人は、上書きしない', () => {
      followUser.mockReturnValue(later<followApi.FollowResult>().promise)
      const store = useFollowStore()
      store.set(user(), true)

      store.learn([user({ following: false })], store.mark())

      expect(store.isFollowing(user())).toBe(true)
    })

    it('読み始めたあとに返事が届いた人も、上書きしない（古い値かもしれない）', async () => {
      const reply = later<followApi.FollowResult>()
      followUser.mockReturnValue(reply.promise)
      const store = useFollowStore()
      store.set(user(), true)

      const mark = store.mark() // 送っている最中に読み始める
      reply.resolve({ following: true, followerCount: 35 })
      await flushPromises()
      store.learn([user({ following: false })], mark)

      expect(store.isFollowing(user())).toBe(true)
    })

    it('同じ人のボタンは、読んだ値でそろう', () => {
      const store = useFollowStore()

      store.learn([user({ following: true })], store.mark())

      expect(store.isFollowing(user({ following: false }))).toBe(true)
    })
  })

  it('別の人になったら空にして、遅れて届いた返事は捨てる', async () => {
    const reply = later<followApi.FollowResult>()
    followUser.mockReturnValue(reply.promise)
    const store = useFollowStore()
    store.set(user(), true)
    store.set(user(), false)

    useAuthStore().user = { ...me, id: 9 }

    expect(store.isFollowing(user())).toBe(false)
    reply.resolve({ following: true, followerCount: 35 })
    await flushPromises()
    expect(store.isFollowing(user())).toBe(false)
    expect(store.followerCount(profile())).toBe(34)
    expect(unfollowUser).not.toHaveBeenCalled() // 前の人の操作を、次の人で送らない
  })

  it('前の人が読み始めた値が、次の人になってから届いても、使わない', () => {
    const store = useFollowStore()
    const before = store.mark() // 前の人が読み始める

    useAuthStore().user = null
    useAuthStore().user = { ...me, id: 9 }
    store.learn([user({ following: false })], store.mark()) // 次の人が読んだ値
    store.learn([user({ following: true })], before) // 前の人の返事が遅れて届く

    expect(store.isFollowing(user())).toBe(false)
  })

  it('ログアウトで空にして、遅れた失敗は文言を出さない', async () => {
    const reply = later<followApi.FollowResult>()
    followUser.mockReturnValue(reply.promise)
    const store = useFollowStore()
    store.set(user(), true)

    useAuthStore().user = null
    reply.reject(new ApiError(null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE))
    await flushPromises()

    expect(useSnackbarStore().message).toBe('')
    expect(store.isFollowing(user())).toBe(false)
  })
})
