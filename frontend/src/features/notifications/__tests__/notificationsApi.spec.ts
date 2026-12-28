import { beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/shared/api/client'
import { fetchNotifications, fetchUnreadCount, markNotificationsRead } from '../notificationsApi'
import { notification } from './fixtures'

vi.mock('@/shared/api/client', () => ({
  api: { get: vi.fn<typeof api.get>(), post: vi.fn<typeof api.post>() },
}))

describe('notificationsApi', () => {
  beforeEach(() => vi.resetAllMocks())

  it.each([null, 'next+/='])(
    '一覧は cursor=%s と verifyUser を送り、ページを返す',
    async (cursor) => {
      const page = { items: [notification()], nextCursor: 'next' }
      vi.mocked(api.get).mockResolvedValue({ data: page })

      expect(await fetchNotifications(cursor)).toEqual(page)
      expect(api.get).toHaveBeenCalledTimes(1)
      expect(api.get).toHaveBeenCalledWith(
        '/notifications',
        expect.objectContaining({ verifyUser: true }),
      )
      const config = vi.mocked(api.get).mock.calls[0]![1]
      expect(config?.params ?? {}).toEqual(cursor === null ? {} : { cursor })
    },
  )

  it('未読の数は verifyUser を付けて聞き、count だけ返す', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { count: 100 } })
    expect(await fetchUnreadCount()).toBe(100)
    expect(api.get).toHaveBeenCalledExactlyOnceWith('/notifications/unread_count', {
      verifyUser: true,
    })
  })

  it('既読は untilId を POST し、readAt を返す', async () => {
    const readAt = '2026-12-28T03:00:00.123Z'
    vi.mocked(api.post).mockResolvedValue({ data: { readAt } })
    expect(await markNotificationsRead(30)).toBe(readAt)
    expect(api.post).toHaveBeenCalledExactlyOnceWith('/notifications/read', { untilId: 30 })
  })
})
