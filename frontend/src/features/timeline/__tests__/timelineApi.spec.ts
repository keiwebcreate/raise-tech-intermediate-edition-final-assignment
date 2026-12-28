import { afterEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/shared/api/client'
import { fetchUserPosts, fetchTimeline, fetchNewCount } from '../timelineApi'

describe('1人の投稿の API（profile.md 7.1）', () => {
  afterEach(() => vi.restoreAllMocks())

  it.each([null, 'next'])('グループの一覧は tab=groups、cursor=%s', async (cursor) => {
    const page = { items: [], nextCursor: null, headCursor: null }
    const get = vi.spyOn(api, 'get').mockResolvedValue({ data: page })
    await expect(fetchTimeline('groups', cursor)).resolves.toEqual(page)
    expect(get).toHaveBeenCalledExactlyOnceWith('/timeline', {
      params: cursor === null ? { tab: 'groups' } : { tab: 'groups', cursor },
    })
  })

  it.each([null, 'head'])('グループの新着数は tab=groups、since=%s', async (since) => {
    const get = vi.spyOn(api, 'get').mockResolvedValue({ data: { count: 3 } })
    await expect(fetchNewCount('groups', since)).resolves.toBe(3)
    expect(get).toHaveBeenCalledExactlyOnceWith('/timeline/new_count', {
      params: since === null ? { tab: 'groups' } : { tab: 'groups', since },
    })
  })

  it('ユーザー名は URL 用にして、続きのときだけ cursor を足す', async () => {
    const get = vi.spyOn(api, 'get').mockResolvedValue({ data: { items: [], nextCursor: null } })

    await fetchUserPosts('a/b', null)
    await fetchUserPosts('taro', 'next')

    expect(get).toHaveBeenNthCalledWith(1, '/users/a%2Fb/posts', { params: {} })
    expect(get).toHaveBeenNthCalledWith(2, '/users/taro/posts', { params: { cursor: 'next' } })
  })
})
