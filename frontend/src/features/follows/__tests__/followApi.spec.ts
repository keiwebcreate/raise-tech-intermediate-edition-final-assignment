import { afterEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/shared/api/client'
import { fetchFollowList, followUser, unfollowUser } from '../followApi'

describe('フォローの API（profile.md 7.2）', () => {
  afterEach(() => vi.restoreAllMocks())

  const result = { following: true, followerCount: 3 }

  it('フォローは PUT、解除は DELETE', async () => {
    const put = vi.spyOn(api, 'put').mockResolvedValue({ data: result })
    const remove = vi.spyOn(api, 'delete').mockResolvedValue({ data: result })

    await expect(followUser('taro')).resolves.toEqual(result)
    await unfollowUser('taro')

    expect(put).toHaveBeenCalledWith('/users/taro/follow')
    expect(remove).toHaveBeenCalledWith('/users/taro/follow')
  })

  it('一覧は following・followers。続きのときだけ cursor を送る', async () => {
    const get = vi.spyOn(api, 'get').mockResolvedValue({ data: { items: [], nextCursor: null } })

    await fetchFollowList('taro', 'following', null)
    await fetchFollowList('taro', 'followers', 'next')

    expect(get).toHaveBeenNthCalledWith(1, '/users/taro/following', { params: {} })
    expect(get).toHaveBeenNthCalledWith(2, '/users/taro/followers', { params: { cursor: 'next' } })
  })
})
