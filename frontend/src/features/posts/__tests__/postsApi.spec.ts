import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  createPost,
  fetchBookPosts,
  fetchBookEvents,
  fetchGroupPosts,
  fetchGroupEvents,
  fetchHashtagPosts,
  updatePost,
  uploadImage,
} from '@/features/posts/postsApi'
import { api } from '@/shared/api/client'
import { eventInput } from '../../events/__tests__/fixtures'

vi.mock('@/shared/api/client', () => ({
  api: {
    get: vi.fn<(url: string, config: unknown) => Promise<unknown>>(),
    post: vi.fn<(url: string, body: unknown) => Promise<unknown>>(),
    patch: vi.fn<(url: string, body: unknown) => Promise<unknown>>(),
  },
}))

// 実際に送る JSON（値のないキーは入らない）
const sent = (send: typeof api.post) => JSON.stringify(vi.mocked(send).mock.calls[0]?.[1])

describe('投稿の API で送る項目', () => {
  it.each([
    ['posts', fetchGroupPosts],
    ['events', fetchGroupEvents],
  ] as const)('グループの %s は cursor と本人確認を付ける', async (kind, read) => {
    const result = { items: [], nextCursor: 'next' }
    vi.mocked(api.get).mockResolvedValue({ data: result })
    await expect(read(5, null)).resolves.toEqual(result)
    await expect(read(5, 'next')).resolves.toEqual(result)
    expect(vi.mocked(api.get).mock.calls).toEqual([
      [`/groups/5/${kind}`, { params: {}, verifyUser: true }],
      [`/groups/5/${kind}`, { params: { cursor: 'next' }, verifyUser: true }],
    ])
  })
  it.each([false, true])('グループの投稿は groupId を送る（イベント=%s）', async (isEvent) => {
    const input = { content: '本文', groupId: 5, ...(isEvent && { event: eventInput() }) }
    await createPost(input)
    expect(api.post).toHaveBeenCalledWith('/posts', {
      type: isEvent ? 'event' : 'normal',
      ...input,
    })
    expect(JSON.parse(sent(api.post)!)).toEqual({
      type: isEvent ? 'event' : 'normal',
      ...input,
    })
  })

  it('グループの外なら groupId のキーを送らない', async () => {
    await createPost({ content: '本文', groupId: undefined })
    expect(JSON.parse(sent(api.post)!)).toEqual({ type: 'normal', content: '本文' })
  })
  it('本のイベントは指定の URL で読み、null の cursor は送らない', async () => {
    const result = { items: [], nextCursor: 'next' }
    vi.mocked(api.get).mockResolvedValue({ data: result })
    await expect(fetchBookEvents(7, null)).resolves.toEqual(result)
    await expect(fetchBookEvents(7, 'next')).resolves.toEqual(result)
    expect(vi.mocked(api.get).mock.calls).toEqual([
      ['/books/7/events', { params: {} }],
      ['/books/7/events', { params: { cursor: 'next' } }],
    ])
  })
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(api.post).mockResolvedValue({ data: {} })
    vi.mocked(api.patch).mockResolvedValue({ data: {} })
  })

  it('直す：イベントは変わった項目だけ送れる', async () => {
    await updatePost(92, { content: '説明', event: { capacity: 7 } })
    expect(api.patch).toHaveBeenCalledWith('/posts/92', { content: '説明', event: { capacity: 7 } })
    expect(JSON.parse(sent(api.patch)!)).toEqual({ content: '説明', event: { capacity: 7 } })
  })

  it('イベントがあれば種類を event にして、イベント・本・画像・番号をそのまま送る', async () => {
    const input = {
      content: '説明',
      event: eventInput(),
      bookId: 7,
      media: ['tmp/1/a.webp'],
      requestKey: 'a'.repeat(32),
    }
    await createPost(input)
    expect(api.post).toHaveBeenCalledWith('/posts', { type: 'event', ...input })
  })

  it('イベントがなければ種類は normal、event のキーは送らない', async () => {
    await createPost({ content: '本文' })
    const payload = JSON.parse(sent(api.post)!)
    expect(payload).toEqual({ type: 'normal', content: '本文' })
    expect(payload).not.toHaveProperty('event')
  })

  it('作る：本がなければ bookId を送らず、あれば送る', async () => {
    await createPost({ content: '本文' })
    expect(sent(api.post)).toBe('{"type":"normal","content":"本文"}')

    vi.mocked(api.post).mockClear()
    await createPost({ content: '本文', bookId: 7 })
    expect(sent(api.post)).toBe('{"type":"normal","content":"本文","bookId":7}')
  })

  it('作るときの送り直しの番号をそのまま送る', async () => {
    const requestKey = 'a'.repeat(32)
    await createPost({ content: '本文', requestKey })
    expect(JSON.parse(sent(api.post)!)).toEqual({ type: 'normal', content: '本文', requestKey })
  })

  it('画像は、ファイルを multipart の file で送り、キーと URL をもらう', async () => {
    const uploaded = { key: 'tmp/1/a.webp', url: 'https://s3.example/a.webp' }
    vi.mocked(api.post).mockResolvedValue({ data: uploaded })
    const file = new File(['x'], 'a.jpg', { type: 'image/jpeg' })

    await expect(uploadImage(file)).resolves.toEqual(uploaded)

    const [url, body] = vi.mocked(api.post).mock.calls[0] ?? []
    expect(url).toBe('/media/images')
    expect((body as FormData).get('file')).toBe(file)
  })

  it('画像がなければ media を送らない。作るときは付ける順のキーを送る', async () => {
    await createPost({ content: '本文', media: undefined })
    expect(sent(api.post)).toBe('{"type":"normal","content":"本文"}')

    vi.mocked(api.post).mockClear()
    await createPost({ content: '本文', media: ['tmp/1/a.webp', 'tmp/1/b.webp'] })
    expect(sent(api.post)).toBe(
      '{"type":"normal","content":"本文","media":["tmp/1/a.webp","tmp/1/b.webp"]}',
    )
  })

  it('直す：media は空の並びでも送る（全部外す）', async () => {
    await updatePost(1, { content: '本文', media: [] })

    expect(sent(api.patch)).toBe('{"content":"本文","media":[]}')
  })

  it('本の投稿は、続きのときだけ目印を付けて読む', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { items: [], nextCursor: null } })

    await fetchBookPosts(7, null)
    await fetchBookPosts(7, 'next')

    expect(vi.mocked(api.get).mock.calls).toEqual([
      ['/books/7/posts', { params: {} }],
      ['/books/7/posts', { params: { cursor: 'next' } }],
    ])
  })

  it('ハッシュタグの投稿は、言葉を URL の形にして送る', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: {} })

    await fetchHashtagPosts('読書', null)
    await fetchHashtagPosts('sf', 'next')

    expect(vi.mocked(api.get).mock.calls).toEqual([
      ['/hashtags/%E8%AA%AD%E6%9B%B8/posts', { params: {} }],
      ['/hashtags/sf/posts', { params: { cursor: 'next' } }],
    ])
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
