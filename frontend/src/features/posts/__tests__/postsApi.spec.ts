import { beforeEach, describe, expect, it, vi } from 'vitest'

import { createPost, updatePost } from '@/features/posts/postsApi'
import { api } from '@/shared/api/client'

vi.mock('@/shared/api/client', () => ({
  api: {
    post: vi.fn<(url: string, body: unknown) => Promise<unknown>>(),
    patch: vi.fn<(url: string, body: unknown) => Promise<unknown>>(),
  },
}))

// 実際に送る JSON（値のないキーは入らない）
const sent = (send: typeof api.post) => JSON.stringify(vi.mocked(send).mock.calls[0]?.[1])

describe('投稿の API で送る項目', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(api.post).mockResolvedValue({ data: {} })
    vi.mocked(api.patch).mockResolvedValue({ data: {} })
  })

  it('作る：本がなければ bookId を送らず、あれば送る', async () => {
    await createPost({ content: '本文' })
    expect(sent(api.post)).toBe('{"type":"normal","content":"本文"}')

    vi.mocked(api.post).mockClear()
    await createPost({ content: '本文', bookId: 7 })
    expect(sent(api.post)).toBe('{"type":"normal","content":"本文","bookId":7}')
  })

  it.each([
    ['変えていなければ送らない', undefined, '{"content":"本文"}'],
    ['外したら null を送る', null, '{"content":"本文","bookId":null}'],
    ['替えたら新しい ID を送る', 9, '{"content":"本文","bookId":9}'],
  ])('直す：本を%s', async (_name, bookId, json) => {
    await updatePost(1, { content: '本文', bookId })

    expect(api.patch).toHaveBeenCalledWith('/posts/1', expect.anything())
    expect(sent(api.patch)).toBe(json)
  })
})
