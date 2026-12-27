import { afterEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/shared/api/client'
import { fetchUserPosts } from '../timelineApi'

describe('1人の投稿の API（profile.md 7.1）', () => {
  afterEach(() => vi.restoreAllMocks())

  it('ユーザー名は URL 用にして、続きのときだけ cursor を足す', async () => {
    const get = vi.spyOn(api, 'get').mockResolvedValue({ data: { items: [], nextCursor: null } })

    await fetchUserPosts('a/b', null)
    await fetchUserPosts('taro', 'next')

    expect(get).toHaveBeenNthCalledWith(1, '/users/a%2Fb/posts', { params: {} })
    expect(get).toHaveBeenNthCalledWith(2, '/users/taro/posts', { params: { cursor: 'next' } })
  })
})
