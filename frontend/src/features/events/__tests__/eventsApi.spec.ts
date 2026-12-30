import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  applyToEvent,
  cancelParticipation,
  cancelEvent,
  fetchParticipants,
  toSummary,
  fetchMyEvents,
  fetchEventCopy,
} from '../eventsApi'
import { api } from '@/shared/api/client'
import { eventDetail } from './fixtures'
import { copySource } from './copyFixtures'

vi.mock('@/shared/api/client', () => ({
  api: {
    post: vi.fn<(url: string) => Promise<unknown>>(),
    get: vi.fn<(url: string) => Promise<unknown>>(),
    put: vi.fn<(url: string) => Promise<unknown>>(),
    delete: vi.fn<(url: string) => Promise<unknown>>(),
  },
}))

describe('イベントの申し込み API', () => {
  beforeEach(() => vi.resetAllMocks())

  it('複製元を本人確認つきで1回だけ読み、返事をそのまま返す', async () => {
    const result = copySource()
    vi.mocked(api.get).mockResolvedValue({ data: result })
    await expect(fetchEventCopy(92)).resolves.toBe(result)
    expect(vi.mocked(api.get).mock.calls).toEqual([['/posts/92/event_copy', { verifyUser: true }]])
  })

  it.each(['upcoming', 'hosting', 'past'] as const)(
    '%s の一覧は tab と続きの目印だけ送る',
    async (tab) => {
      const result = { items: [], nextCursor: 'next' }
      vi.mocked(api.get).mockResolvedValue({ data: result })
      await expect(fetchMyEvents(tab, null)).resolves.toEqual(result)
      await expect(fetchMyEvents(tab, 'next')).resolves.toEqual(result)
      expect(vi.mocked(api.get).mock.calls).toEqual([
        ['/events', { params: { tab } }],
        ['/events', { params: { tab, cursor: 'next' } }],
      ])
    },
  )

  it('POST /posts/{id}/event_cancellation に本文なしで送り、開催者の URL を含む詳細を返す', async () => {
    const detail = eventDetail({
      status: 'canceled',
      myRole: 'host',
      onlineUrl: 'https://meet.example/host',
    })
    vi.mocked(api.post).mockResolvedValue({ data: detail })
    await expect(cancelEvent(92)).resolves.toEqual(detail)
    expect(vi.mocked(api.post).mock.calls).toEqual([['/posts/92/event_cancellation']])
  })

  it('GET /posts/{id}/participants で参加者を読む', async () => {
    const result = { host: { id: 1 }, participants: [], waitingCount: 0 }
    vi.mocked(api.get).mockResolvedValue({ data: result })
    await expect(fetchParticipants(92)).resolves.toEqual(result)
    expect(vi.mocked(api.get).mock.calls).toEqual([['/posts/92/participants']])
  })

  it('toSummary は URL とプレビューをキーごと落とし、元の詳細を変えない', () => {
    const detail = eventDetail({ onlineUrl: 'https://meet.example/host' })
    const original = structuredClone(detail)
    const result = toSummary(detail)
    const { onlineUrl: _url, participantsPreview: _preview, ...expected } = original
    expect(result).toEqual(expected)
    expect(result).not.toHaveProperty('onlineUrl')
    expect(result).not.toHaveProperty('participantsPreview')
    expect(detail).toEqual(original)
    expect(result).not.toBe(detail)
  })

  it('PUT /posts/{id}/participation に本文なしで送り、詳細を返す', async () => {
    const detail = eventDetail({ myRole: 'participating', onlineUrl: 'https://meet.example/a' })
    vi.mocked(api.put).mockResolvedValue({ data: detail })
    await expect(applyToEvent(83)).resolves.toEqual(detail)
    expect(api.put).toHaveBeenCalledTimes(1)
    expect(vi.mocked(api.put).mock.calls[0]?.[0]).toBe('/posts/83/participation')
    expect(vi.mocked(api.put).mock.calls[0]?.[1]).toBeUndefined()
  })

  it('DELETE /posts/{id}/participation に本文なしで送り、URL のない詳細を返す', async () => {
    const detail = eventDetail()
    vi.mocked(api.delete).mockResolvedValue({ data: detail })
    await expect(cancelParticipation(83)).resolves.toEqual(detail)
    expect(api.delete).toHaveBeenCalledTimes(1)
    expect(vi.mocked(api.delete).mock.calls[0]?.[0]).toBe('/posts/83/participation')
    expect(vi.mocked(api.delete).mock.calls[0]?.[1]).toBeUndefined()
  })
})
