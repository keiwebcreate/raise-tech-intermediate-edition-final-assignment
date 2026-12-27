import { beforeEach, describe, expect, it, vi } from 'vitest'
import { applyToEvent, cancelParticipation } from '../eventsApi'
import { api } from '@/shared/api/client'
import { eventDetail } from './fixtures'

vi.mock('@/shared/api/client', () => ({
  api: {
    put: vi.fn<(url: string) => Promise<unknown>>(),
    delete: vi.fn<(url: string) => Promise<unknown>>(),
  },
}))

describe('イベントの申し込み API', () => {
  beforeEach(() => vi.resetAllMocks())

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
