import { beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '@/shared/api/client'
import { createArticle, fetchUserArticles, updateArticle } from '../articlesApi'
import { articlePost } from './fixtures'

vi.mock('@/shared/api/client', () => ({
  api: {
    get: vi.fn<(url: string, config: unknown) => Promise<unknown>>(),
    post: vi.fn<(url: string, input: unknown) => Promise<unknown>>(),
    patch: vi.fn<(url: string, input: unknown) => Promise<unknown>>(),
  },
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

describe('記事を公開・編集する API', () => {
  beforeEach(() => vi.resetAllMocks())
  it.each([null, 5])('groupId=%s を省かず POST /articles に送る', async (groupId) => {
    const input = {
      title: '題名',
      headerImageKey: null,
      bookId: null,
      blocks: [{ type: 'paragraph' as const, text: '本文' }],
      groupId,
      requestKey: 'a'.repeat(32),
    }
    const saved = articlePost()
    vi.mocked(api.post).mockResolvedValue({ data: saved })
    await expect(createArticle(input)).resolves.toEqual(saved)
    expect(api.post).toHaveBeenCalledExactlyOnceWith('/articles', input)
    expect(api.post).toHaveBeenCalledWith('/articles', expect.objectContaining({ groupId }))
  })
  it('下書きからの公開は draftId も POST /articles に送る', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: articlePost() })
    await createArticle({
      title: '題名',
      headerImageKey: null,
      bookId: null,
      blocks: [{ type: 'paragraph', text: '本文' }],
      groupId: null,
      draftId: 9,
      requestKey: 'b'.repeat(32),
    })
    expect(api.post).toHaveBeenCalledExactlyOnceWith(
      '/articles',
      expect.objectContaining({ draftId: 9, groupId: null }),
    )
  })
  it('PATCH は変更した項目と明示した null だけを送る', async () => {
    const input = { title: '直した題名', headerImageKey: null, bookId: null }
    const saved = articlePost()
    vi.mocked(api.patch).mockResolvedValue({ data: saved })
    await expect(updateArticle(42, input)).resolves.toEqual(saved)
    expect(api.patch).toHaveBeenCalledExactlyOnceWith('/articles/42', input)
  })
})
