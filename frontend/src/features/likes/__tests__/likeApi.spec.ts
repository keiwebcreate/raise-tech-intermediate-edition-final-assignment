import { beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/shared/api/client'
import { fetchPostLikes, likePost, unlikePost } from '../likeApi'

vi.mock('@/shared/api/client', () => ({
  api: { get: vi.fn<() => unknown>(), put: vi.fn<() => unknown>(), delete: vi.fn<() => unknown>() },
}))

describe('likeApi（いいねの API）', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(api.put).mockResolvedValue({ data: { liked: true, likeCount: 2 } })
    vi.mocked(api.delete).mockResolvedValue({ data: { liked: false, likeCount: 1 } })
    vi.mocked(api.get).mockResolvedValue({ data: { items: [], nextCursor: null } })
  })

  it('いいねは PUT、取り消しは DELETE', async () => {
    expect(await likePost(5)).toEqual({ liked: true, likeCount: 2 })
    expect(await unlikePost(5)).toEqual({ liked: false, likeCount: 1 })

    expect(api.put).toHaveBeenCalledWith('/posts/5/like')
    expect(api.delete).toHaveBeenCalledWith('/posts/5/like')
  })

  it('いいねした人の一覧は、目印があれば付ける', async () => {
    await fetchPostLikes(5, null)
    await fetchPostLikes(5, 'next')

    expect(api.get).toHaveBeenNthCalledWith(1, '/posts/5/likes', { params: {} })
    expect(api.get).toHaveBeenNthCalledWith(2, '/posts/5/likes', { params: { cursor: 'next' } })
  })
})
