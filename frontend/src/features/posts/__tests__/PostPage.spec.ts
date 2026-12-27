import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import * as commentsApi from '@/features/comments/commentsApi'
import { comment, myComment } from '@/features/comments/__tests__/fixtures'
import * as likeApi from '@/features/likes/likeApi'
import { emitPostEvent } from '@/features/posts/postEvents'
import * as followApi from '@/features/follows/followApi'
import * as postsApi from '@/features/posts/postsApi'
import { ApiError, NETWORK_ERROR_MESSAGE } from '@/shared/api/errors'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { body, click, mountScreen } from '../../../shared/__tests__/mountScreen'
import { user } from '../../follows/__tests__/fixtures'
import { post, postDetail } from './fixtures'

vi.mock('@/features/comments/commentsApi')
vi.mock('@/features/follows/followApi')
vi.mock('@/features/likes/likeApi')
vi.mock('@/features/posts/postsApi')

describe('PostPage（S-04）', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    stubBrowserForVuetify()
    vi.mocked(postsApi.fetchPost).mockImplementation(async (id) =>
      postDetail({ id, content: `投稿${id}` }),
    )
    vi.mocked(commentsApi.fetchComments).mockResolvedValue({ items: [], nextCursor: null })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  it('URL の番号の投稿を出し、別の番号に変わったら読み直す', async () => {
    const { wrapper, router } = await mountScreen('/posts/1')
    expect(postsApi.fetchPost).toHaveBeenCalledWith(1)
    expect(wrapper.text()).toContain('投稿1')

    await router.push('/posts/2')
    await flushPromises()

    expect(postsApi.fetchPost).toHaveBeenCalledWith(2)
    expect(wrapper.text()).toContain('投稿2')
    expect(wrapper.text()).not.toContain('投稿1')
  })

  it('ない投稿は「この投稿は見つかりません」', async () => {
    vi.mocked(postsApi.fetchPost).mockRejectedValue(
      new ApiError(404, 'POST_NOT_FOUND', 'この投稿は見つかりません'),
    )

    const { wrapper } = await mountScreen('/posts/99')

    expect(wrapper.text()).toContain('この投稿は見つかりません')
  })

  it('ほかの失敗は「読み込みに失敗しました」で、もう一度読める', async () => {
    vi.mocked(postsApi.fetchPost)
      .mockRejectedValueOnce(new ApiError(500, 'INTERNAL_ERROR', NETWORK_ERROR_MESSAGE))
      .mockResolvedValue(postDetail({ content: '読めた' }))

    const { wrapper } = await mountScreen('/posts/1')
    expect(wrapper.text()).toContain('読み込みに失敗しました')
    await click('[data-test="reload"]')

    expect(wrapper.text()).toContain('読めた')
  })

  it('直したという知らせで、表示を替える', async () => {
    const { wrapper } = await mountScreen('/posts/1')

    emitPostEvent({ type: 'updated', post: post({ content: '直した' }) })
    await flushPromises()

    expect(wrapper.text()).toContain('直した')
  })

  it('消したら、ひとつ前の画面がなければホームへ', async () => {
    const { router } = await mountScreen('/posts/1')

    emitPostEvent({ type: 'deleted', id: 1 })

    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/'))
  })

  it('ほかの投稿を消した知らせでは、動かない', async () => {
    const { router, wrapper } = await mountScreen('/posts/1')

    emitPostEvent({ type: 'deleted', id: 2 })
    await flushPromises()

    expect(router.currentRoute.value.path).toBe('/posts/1')
    expect(wrapper.text()).toContain('投稿1')
  })

  describe('投稿した人のフォロー', () => {
    const other = () =>
      postDetail({
        mine: false,
        canDelete: false,
        author: user({ id: 2, username: 'hanako', displayName: '花子' }),
      })

    beforeEach(() => {
      vi.mocked(postsApi.fetchPost).mockResolvedValue(other())
      vi.mocked(followApi.followUser).mockResolvedValue({ following: true, followerCount: 1 })
    })

    it('他の人の投稿には、ボタンを出す', async () => {
      await mountScreen('/posts/1')

      await click('button[aria-label="フォローする（@hanako）"]')

      expect(followApi.followUser).toHaveBeenCalledWith('hanako')
    })

    it('直したという知らせ（author にフォローの項目がない）でも、ボタンは残る', async () => {
      const { wrapper } = await mountScreen('/posts/1')

      emitPostEvent({
        type: 'updated',
        post: post({
          content: '直した',
          author: { id: 2, username: 'hanako', displayName: '花子', iconUrl: null },
        }),
      })
      await flushPromises()

      expect(wrapper.text()).toContain('直した')
      expect(wrapper.find('button[aria-label="フォローする（@hanako）"]').exists()).toBe(true)
    })

    it('自分の投稿には、ボタンを出さない', async () => {
      vi.mocked(postsApi.fetchPost).mockResolvedValue(postDetail())

      const { wrapper } = await mountScreen('/posts/1')

      expect(wrapper.find('button[aria-label^="フォロー"]').exists()).toBe(false)
    })
  })

  it('読み直した投稿の値を、いいねの状態に使う', async () => {
    vi.mocked(postsApi.fetchPost).mockResolvedValue(postDetail({ liked: true, likeCount: 3 }))

    const { wrapper } = await mountScreen('/posts/1')

    expect(wrapper.get('[data-test="like"]').attributes('aria-pressed')).toBe('true')
    expect(wrapper.get('[data-test="like-count"]').text()).toBe('3')
  })

  it('消されていた投稿のハートを押すと、ひとつ前の画面へ戻る', async () => {
    vi.mocked(likeApi.likePost).mockRejectedValue(
      new ApiError(404, 'POST_NOT_FOUND', 'この投稿は見つかりません'),
    )
    const { router } = await mountScreen('/posts/1')

    await click('[data-test="like"]')

    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/'))
  })

  describe('コメント', () => {
    const count = () => body().get('[data-test="comment-count"]').text()
    const one = (content: string) => ({ items: [comment({ content })], nextCursor: null })

    it('投稿が読めてから、その投稿のコメントを出す', async () => {
      vi.mocked(commentsApi.fetchComments).mockResolvedValue(one('参加します'))

      const { wrapper } = await mountScreen('/posts/3')

      expect(commentsApi.fetchComments).toHaveBeenCalledWith(3, null)
      expect(wrapper.text()).toContain('参加します')
    })

    it('ない投稿では、コメントを読まない', async () => {
      vi.mocked(postsApi.fetchPost).mockRejectedValue(
        new ApiError(404, 'POST_NOT_FOUND', 'この投稿は見つかりません'),
      )

      await mountScreen('/posts/99')

      expect(commentsApi.fetchComments).not.toHaveBeenCalled()
    })

    it('書くと投稿の数が増え、消すと減る', async () => {
      vi.mocked(postsApi.fetchPost).mockResolvedValue(postDetail({ commentCount: 4 }))
      vi.mocked(commentsApi.createComment).mockResolvedValue(myComment({ id: 9 }))
      vi.mocked(commentsApi.deleteComment).mockResolvedValue()
      await mountScreen('/posts/1')
      expect(count()).toBe('4')

      await body().get('textarea[name="content"]').setValue('本文')
      await body().get('form').trigger('submit')
      await flushPromises()
      expect(count()).toBe('5')

      await click('[data-test="delete-comment"]')
      await click('[data-test="confirm"]')
      expect(count()).toBe('4')
    })

    it('数は 0 より小さくしない', async () => {
      vi.mocked(commentsApi.fetchComments).mockResolvedValue({
        items: [myComment()],
        nextCursor: null,
      })
      vi.mocked(commentsApi.deleteComment).mockResolvedValue()
      await mountScreen('/posts/1')

      await click('[data-test="delete-comment"]')
      await click('[data-test="confirm"]')

      expect(count()).toBe('0')
    })

    it('投稿を直しても、コメントの数と一覧は残る', async () => {
      vi.mocked(commentsApi.fetchComments).mockResolvedValue(one('残るコメント'))
      const { wrapper } = await mountScreen('/posts/1')

      emitPostEvent({ type: 'updated', post: post({ content: '直した', commentCount: 2 }) })
      await flushPromises()

      expect(count()).toBe('2')
      expect(wrapper.text()).toContain('残るコメント')
      expect(commentsApi.fetchComments).toHaveBeenCalledTimes(1)
    })

    it('別の投稿へ移ったら、前のコメントは残らない', async () => {
      vi.mocked(commentsApi.fetchComments).mockImplementation(async (postId) =>
        one(`投稿${postId}へのコメント`),
      )
      const { wrapper, router } = await mountScreen('/posts/1')

      await router.push('/posts/2')
      await flushPromises()

      expect(wrapper.text()).toContain('投稿2へのコメント')
      expect(wrapper.text()).not.toContain('投稿1へのコメント')
    })

    it('吹き出しを押すと、入力欄へカーソルが移る', async () => {
      await mountScreen('/posts/1')

      await click('[data-test="comment-count"]')

      expect(document.activeElement).toBe(body().get('textarea[name="content"]').element)
    })
  })
})
