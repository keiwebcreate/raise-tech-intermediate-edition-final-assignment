import { beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '@/shared/api/client'
import {
  createArticleDraft,
  deleteArticleDraft,
  fetchArticleDraft,
  fetchArticleDrafts,
  updateArticleDraft,
} from '../articleDraftsApi'
import { draftSummary, savedDraft } from './fixtures'

vi.mock('@/shared/api/client', () => ({
  api: {
    get: vi.fn<(url: string, config: unknown) => Promise<unknown>>(),
    post: vi.fn<(url: string, input: unknown) => Promise<unknown>>(),
    patch: vi.fn<(url: string, input: unknown) => Promise<unknown>>(),
    delete: vi.fn<(url: string) => Promise<unknown>>(),
  },
}))

const input = {
  title: '',
  headerImageKey: null,
  bookId: null,
  blocks: [{ type: 'paragraph' as const, text: '' }],
}
const sent = (mock: typeof api.post) => vi.mocked(mock).mock.calls[0]![1] as object

describe('記事の下書きの API', () => {
  beforeEach(() => vi.resetAllMocks())

  it('一覧は verifyUser を付けて GET /articles/drafts し、items を返す', async () => {
    const items = [draftSummary(), draftSummary({ id: 8 })]
    vi.mocked(api.get).mockResolvedValue({ data: { items } })
    await expect(fetchArticleDrafts()).resolves.toEqual(items)
    expect(api.get).toHaveBeenCalledExactlyOnceWith('/articles/drafts', { verifyUser: true })
  })

  it('1件は verifyUser を付けて GET /articles/drafts/{id}', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: savedDraft() })
    await expect(fetchArticleDraft(9)).resolves.toEqual(savedDraft())
    expect(api.get).toHaveBeenCalledExactlyOnceWith('/articles/drafts/9', { verifyUser: true })
  })

  it.each([null, 5])(
    '作るときは groupId=%s をそのまま POST /articles/drafts に送る',
    async (id) => {
      vi.mocked(api.post).mockResolvedValue({ data: savedDraft() })
      await expect(createArticleDraft({ ...input, groupId: id })).resolves.toEqual(savedDraft())
      expect(api.post).toHaveBeenCalledExactlyOnceWith('/articles/drafts', {
        ...input,
        groupId: id,
      })
      expect(Object.hasOwn(sent(api.post), 'groupId')).toBe(true)
    },
  )

  it('保存で groupId を渡さなければ、送る中身に項目がない', async () => {
    vi.mocked(api.patch).mockResolvedValue({ data: savedDraft() })
    await expect(updateArticleDraft(9, input)).resolves.toEqual(savedDraft())
    expect(api.patch).toHaveBeenCalledExactlyOnceWith('/articles/drafts/9', input)
    expect(Object.hasOwn(sent(api.patch), 'groupId')).toBe(false)
  })

  it.each([null, 5])('保存で渡した groupId=%s は、そのまま PATCH に入る', async (id) => {
    vi.mocked(api.patch).mockResolvedValue({ data: savedDraft() })
    await updateArticleDraft(9, { ...input, groupId: id })
    expect(api.patch).toHaveBeenCalledExactlyOnceWith('/articles/drafts/9', {
      ...input,
      groupId: id,
    })
    expect(Object.hasOwn(sent(api.patch), 'groupId')).toBe(true)
  })

  it('削除は DELETE /articles/drafts/{id}', async () => {
    vi.mocked(api.delete).mockResolvedValue({ data: '' })
    await expect(deleteArticleDraft(9)).resolves.toBeUndefined()
    expect(api.delete).toHaveBeenCalledExactlyOnceWith('/articles/drafts/9')
  })
})
