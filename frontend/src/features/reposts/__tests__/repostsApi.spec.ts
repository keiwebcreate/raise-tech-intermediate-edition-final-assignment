import { beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/shared/api/client'
import { fetchPostReposts, repostPost, unrepostPost } from '../repostsApi'

vi.mock('@/shared/api/client', () => ({
  api: { get: vi.fn<() => unknown>(), put: vi.fn<() => unknown>(), delete: vi.fn<() => unknown>() },
}))

describe('repostsApi（リポストの API）', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(api.put).mockResolvedValue({ data: { reposted: true, repostCount: 2 } })
    vi.mocked(api.delete).mockResolvedValue({ data: { reposted: false, repostCount: 1 } })
    vi.mocked(api.get).mockResolvedValue({ data: { items: [], nextCursor: null } })
  })

  it('リポストは PUT、取り消しは DELETE', async () => {
    expect(await repostPost(5)).toEqual({ reposted: true, repostCount: 2 })
    expect(await unrepostPost(5)).toEqual({ reposted: false, repostCount: 1 })

    expect(api.put).toHaveBeenCalledWith('/posts/5/repost')
    expect(api.delete).toHaveBeenCalledWith('/posts/5/repost')
  })

  it('リポストした人の一覧は、目印があれば付ける', async () => {
    await fetchPostReposts(5, null)
    await fetchPostReposts(5, 'next')

    expect(api.get).toHaveBeenNthCalledWith(1, '/posts/5/reposts', { params: {} })
    expect(api.get).toHaveBeenNthCalledWith(2, '/posts/5/reposts', { params: { cursor: 'next' } })
  })
})
