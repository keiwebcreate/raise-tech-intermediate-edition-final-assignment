import { beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/shared/api/client'
import {
  createComment,
  deleteComment,
  fetchCommentLikes,
  fetchComments,
  fetchReplies,
  likeComment,
  unlikeComment,
} from '../commentsApi'

vi.mock('@/shared/api/client', () => ({
  api: {
    get: vi.fn<() => unknown>(),
    post: vi.fn<() => unknown>(),
    put: vi.fn<() => unknown>(),
    delete: vi.fn<() => unknown>(),
  },
}))

describe('commentsApi（コメントの API）', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(api.get).mockResolvedValue({ data: { items: [], nextCursor: null } })
    vi.mocked(api.post).mockResolvedValue({ data: { id: 3 } })
    vi.mocked(api.put).mockResolvedValue({ data: { liked: true, likeCount: 2 } })
    vi.mocked(api.delete).mockResolvedValue({ data: { liked: false, likeCount: 1 } })
  })

  it('一覧は投稿の下の URL で、目印があれば付ける', async () => {
    await fetchComments(5, null)
    await fetchComments(5, 'next')

    expect(api.get).toHaveBeenNthCalledWith(1, '/posts/5/comments', { params: {} })
    expect(api.get).toHaveBeenNthCalledWith(2, '/posts/5/comments', { params: { cursor: 'next' } })
  })

  it('返信の一覧はコメントの下の URL で、目印があれば付ける', async () => {
    await fetchReplies(3, null)
    await fetchReplies(3, 'next')

    expect(api.get).toHaveBeenNthCalledWith(1, '/comments/3/replies', { params: {} })
    expect(api.get).toHaveBeenNthCalledWith(2, '/comments/3/replies', {
      params: { cursor: 'next' },
    })
  })

  it('書くのは POST、消すのは DELETE', async () => {
    expect(await createComment(5, { content: '本文' })).toEqual({ id: 3 })
    await deleteComment(3)

    expect(api.post).toHaveBeenCalledWith('/posts/5/comments', { content: '本文' })
    expect(api.delete).toHaveBeenCalledWith('/comments/3')
  })

  it('コメントと返信の送り直しの番号をそのまま送る', async () => {
    const requestKey = 'a'.repeat(32)
    await createComment(5, { content: '本文', requestKey })
    await createComment(5, { content: '返信', parentCommentId: 3, requestKey })
    expect(api.post).toHaveBeenNthCalledWith(1, '/posts/5/comments', {
      content: '本文',
      requestKey,
    })
    expect(api.post).toHaveBeenNthCalledWith(2, '/posts/5/comments', {
      content: '返信',
      parentCommentId: 3,
      requestKey,
    })
  })

  it('いいねは PUT、取り消しは DELETE', async () => {
    expect(await likeComment(3)).toEqual({ liked: true, likeCount: 2 })
    expect(await unlikeComment(3)).toEqual({ liked: false, likeCount: 1 })

    expect(api.put).toHaveBeenCalledWith('/comments/3/like')
    expect(api.delete).toHaveBeenCalledWith('/comments/3/like')
  })

  it('いいねした人の一覧は、目印があれば付ける', async () => {
    await fetchCommentLikes(3, null)
    await fetchCommentLikes(3, 'next')

    expect(api.get).toHaveBeenNthCalledWith(1, '/comments/3/likes', { params: {} })
    expect(api.get).toHaveBeenNthCalledWith(2, '/comments/3/likes', { params: { cursor: 'next' } })
  })
})
