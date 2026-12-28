import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { useAuthStore } from '@/features/auth/authStore'
import { me } from '../../../shared/__tests__/mountScreen'
import { fetchUnreadCount } from '../notificationsApi'
import { useUnreadStore } from '../unreadStore'
import { deferred } from './fixtures'

vi.mock('../notificationsApi')

describe('unreadStore', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    setActivePinia(createPinia())
    useAuthStore().user = me
  })

  it('はじめは0。refresh は数を聞いて更新する', async () => {
    const store = useUnreadStore()
    expect(store.count).toBe(0)
    vi.mocked(fetchUnreadCount).mockResolvedValue(99)
    await store.refresh()
    expect(store.count).toBe(99)
    expect(fetchUnreadCount).toHaveBeenCalledTimes(1)
  })

  it('続けて聞くと、あとに送った返事だけを使う', async () => {
    const old = deferred<number>()
    const latest = deferred<number>()
    vi.mocked(fetchUnreadCount).mockReturnValueOnce(old.promise).mockReturnValueOnce(latest.promise)
    const store = useUnreadStore()
    const first = store.refresh()
    const second = store.refresh()
    latest.resolve(3)
    await second
    expect(store.count).toBe(3)
    old.resolve(90)
    await first
    expect(store.count).toBe(3)
  })

  it('clear は即座に0にし、まだ届かない返事を捨てる', async () => {
    const late = deferred<number>()
    vi.mocked(fetchUnreadCount).mockResolvedValueOnce(5).mockReturnValueOnce(late.promise)
    const store = useUnreadStore()
    await store.refresh()
    const pending = store.refresh()
    store.clear()
    expect(store.count).toBe(0)
    late.resolve(8)
    await pending
    expect(store.count).toBe(0)
  })

  it('失敗しても投げず、今の数を残す', async () => {
    vi.mocked(fetchUnreadCount).mockResolvedValueOnce(5).mockRejectedValueOnce(new Error('offline'))
    const store = useUnreadStore()
    await store.refresh()
    await expect(store.refresh()).resolves.toBeUndefined()
    expect(store.count).toBe(5)
  })

  it.each([null, { ...me, id: 2 }])(
    '人が替わるかログアウトしたら同期的に clear する (%j)',
    async (user) => {
      const late = deferred<number>()
      vi.mocked(fetchUnreadCount).mockResolvedValueOnce(6).mockReturnValueOnce(late.promise)
      const store = useUnreadStore()
      await store.refresh()
      const pending = store.refresh()
      useAuthStore().user = user
      expect(store.count).toBe(0)
      late.resolve(9)
      await pending
      expect(store.count).toBe(0)
    },
  )

  it('同じ ID のプロフィール更新では数を消さない', async () => {
    vi.mocked(fetchUnreadCount).mockResolvedValue(4)
    const store = useUnreadStore()
    await store.refresh()
    useAuthStore().user = { ...me, displayName: '新しい名前' }
    expect(store.count).toBe(4)
  })
})
