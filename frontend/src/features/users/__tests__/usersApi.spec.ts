import { afterEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/shared/api/client'
import { searchUsers } from '../usersApi'

describe('ユーザー検索の API（user-search.md 7章）', () => {
  afterEach(() => vi.restoreAllMocks())

  it('言葉を q で送り、続きのときだけ cursor を足す', async () => {
    const get = vi.spyOn(api, 'get').mockResolvedValue({ data: { items: [], nextCursor: null } })

    await searchUsers('taro', null)
    await searchUsers('taro', 'next')

    expect(get).toHaveBeenNthCalledWith(1, '/users', { params: { q: 'taro' } })
    expect(get).toHaveBeenNthCalledWith(2, '/users', { params: { q: 'taro', cursor: 'next' } })
  })
})
