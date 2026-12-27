import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import * as likeApi from '@/features/likes/likeApi'
import { emitPostEvent } from '@/features/posts/postEvents'
import * as followApi from '@/features/follows/followApi'
import * as postsApi from '@/features/posts/postsApi'
import { ApiError, NETWORK_ERROR_MESSAGE } from '@/shared/api/errors'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { click, mountScreen } from '../../../shared/__tests__/mountScreen'
import { user } from '../../follows/__tests__/fixtures'
import { post, postDetail } from './fixtures'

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
})
