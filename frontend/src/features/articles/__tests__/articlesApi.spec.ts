import { beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '@/shared/api/client'
import { fetchUserArticles } from '../articlesApi'
import { articlePost } from './fixtures'

vi.mock('@/shared/api/client', () => ({
  api: { get: vi.fn<(url: string, config: unknown) => Promise<unknown>>() },
}))

describe('プロフィールの記事 API', () => {
  beforeEach(() => vi.resetAllMocks())

  it.each([null, 'next/+=='])(
    'cursor=%s を指定の URL に渡し、Post の一覧を返す',
    async (cursor) => {
      const page = { items: [articlePost()], nextCursor: 'next' }
      vi.mocked(api.get).mockResolvedValue({ data: page })
      await expect(fetchUserArticles('taro', cursor)).resolves.toEqual(page)
      expect(api.get).toHaveBeenCalledExactlyOnceWith('/users/taro/articles', {
        params: cursor === null ? {} : { cursor },
      })
    },
  )

  it('ユーザー名を URL の1区間としてエンコードする', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { items: [], nextCursor: null } })
    await fetchUserArticles('読者 /?#', null)
    expect(api.get).toHaveBeenCalledExactlyOnceWith(
      `/users/${encodeURIComponent('読者 /?#')}/articles`,
      { params: {} },
    )
  })
})
