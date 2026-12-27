import { afterEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/shared/api/client'
import { searchUsers, updateProfile, uploadIcon } from '../usersApi'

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

describe('プロフィールを直す API（profile.md 7.1・post.md 7.1）', () => {
  afterEach(() => vi.restoreAllMocks())

  it('アイコンの画像は file という名前で送り、一時置き場のキーと見本の URL を受け取る', async () => {
    const uploaded = { key: 'tmp/1/a.webp', url: 'http://127.0.0.1:9091/tmp/1/a.webp' }
    const post = vi.spyOn(api, 'post').mockResolvedValue({ data: uploaded })
    const file = new File(['x'], 'me.png', { type: 'image/png' })

    await expect(uploadIcon(file)).resolves.toEqual(uploaded)

    expect(post).toHaveBeenCalledWith('/media/icons', expect.any(FormData))
    expect((post.mock.calls[0]![1] as FormData).get('file')).toBe(file)
  })

  it('直すのは PATCH /users/me', async () => {
    const patch = vi.spyOn(api, 'patch').mockResolvedValue({ data: { id: 1 } })

    await updateProfile({ displayName: 'たろう', bio: '', iconKey: null })

    expect(patch).toHaveBeenCalledWith('/users/me', {
      displayName: 'たろう',
      bio: '',
      iconKey: null,
    })
  })
})
