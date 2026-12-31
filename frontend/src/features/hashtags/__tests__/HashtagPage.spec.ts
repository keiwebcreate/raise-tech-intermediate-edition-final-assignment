import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { usePostLikeStore } from '@/features/likes/postLikeStore'
import { emitPostEvent } from '@/features/posts/postEvents'
import * as postsApi from '@/features/posts/postsApi'
import { ApiError, NETWORK_ERROR_MESSAGE } from '@/shared/api/errors'
import InfiniteScroll from '@/shared/InfiniteScroll.vue'
import type { CursorPage } from '@/shared/useCursorList'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { click, mountScreen } from '../../../shared/__tests__/mountScreen'
import { post, type PostValues } from '../../posts/__tests__/fixtures'
import { articlePost } from '../../articles/__tests__/fixtures'
import { checkArticleRenderErrors } from '../../articles/__tests__/renderErrors'
import { mockRepostRequests, expectReposts } from '../../posts/__tests__/repostHelpers'

vi.mock('@/features/posts/postsApi')

const fetchHashtagPosts = vi.mocked(postsApi.fetchHashtagPosts)

type Page = CursorPage<postsApi.Post>
const found = (items: postsApi.Post[], nextCursor: string | null = null): Page => ({
  items,
  nextCursor,
})

const tagged = (values: PostValues = {}) => post({ content: '今日の一冊 #読書会', ...values })

const URL_PATH = '/hashtags/%E8%AA%AD%E6%9B%B8%E4%BC%9A' // /hashtags/読書会

describe('ハッシュタグの投稿一覧（S-10）', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    stubBrowserForVuetify()
    fetchHashtagPosts.mockResolvedValue(found([tagged()]))
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  describe('リポストのボタン', () => {
    beforeEach(() => mockRepostRequests())
    afterEach(() => vi.restoreAllMocks())
    it('読み直した値で、覚えていた色と数を上書きする', async () => {
      fetchHashtagPosts.mockResolvedValue(found([tagged({ repostCount: 2 })]))
      const { wrapper, router } = await mountScreen(URL_PATH)
      await click('[data-test="repost"]')
      expectReposts(wrapper, 3, true)
      fetchHashtagPosts
        .mockResolvedValueOnce(found([]))
        .mockResolvedValue(found([tagged({ repostCount: 8 })]))
      await router.push('/hashtags/sf')
      await flushPromises()
      await router.push(URL_PATH)
      await flushPromises()
      expect(fetchHashtagPosts).toHaveBeenLastCalledWith('読書会', null)
      expectReposts(wrapper, 8, false)
    })
  })

  const contents = (wrapper: Awaited<ReturnType<typeof mountScreen>>['wrapper']) =>
    wrapper.findAll('[data-test="content"]').map((item) => item.text())

  it('その言葉の投稿を読み、見出しは「#」＋言葉', async () => {
    const { wrapper } = await mountScreen(URL_PATH)

    expect(fetchHashtagPosts).toHaveBeenCalledTimes(1)
    expect(fetchHashtagPosts).toHaveBeenCalledWith('読書会', null)
    expect(contents(wrapper)).toEqual(['今日の一冊 #読書会'])
  })

  it('上の帯に見出しを出し、「戻る」がある', async () => {
    const { pinia, router } = await mountScreen(URL_PATH)
    const { usePageTitleStore } = await import('@/shared/layout/pageTitleStore')

    expect(usePageTitleStore(pinia).current).toEqual({
      path: router.currentRoute.value.path,
      title: '#読書会',
    })
    expect(router.currentRoute.value.meta.back).toBe(true)
  })

  it('/hashtags/SF は sf で読む', async () => {
    const { pinia } = await mountScreen('/hashtags/SF')
    const { usePageTitleStore } = await import('@/shared/layout/pageTitleStore')

    expect(fetchHashtagPosts).toHaveBeenCalledWith('sf', null)
    expect(usePageTitleStore(pinia).current?.title).toBe('#sf')
  })

  it.each(['/hashtags/..', '/hashtags/a.b', '/hashtags/2027', `/hashtags/${'a'.repeat(31)}`])(
    'ハッシュタグになれない言葉（%s）は、呼ばずに空の一覧',
    async (path) => {
      const { wrapper } = await mountScreen(path)

      expect(fetchHashtagPosts).not.toHaveBeenCalled()
      expect(wrapper.text()).toContain('の投稿はまだありません')
    },
  )

  it('読み込み中はスケルトン', async () => {
    fetchHashtagPosts.mockReturnValue(new Promise(() => {}))

    const { wrapper } = await mountScreen(URL_PATH)

    expect(wrapper.find('.v-skeleton-loader').exists()).toBe(true)
  })

  it('1件もないときは、言葉を入れた文言', async () => {
    fetchHashtagPosts.mockResolvedValue(found([]))

    const { wrapper } = await mountScreen(URL_PATH)

    expect(wrapper.text()).toContain('#読書会 の投稿はまだありません')
  })

  it('失敗したら「もう一度読み込む」で読み直す', async () => {
    fetchHashtagPosts.mockRejectedValueOnce(
      new ApiError(500, 'INTERNAL_ERROR', NETWORK_ERROR_MESSAGE),
    )
    const { wrapper } = await mountScreen(URL_PATH)
    expect(wrapper.get('[role="alert"]').text()).toBe('読み込みに失敗しました')

    await click('[data-test="reload"]')

    expect(fetchHashtagPosts).toHaveBeenCalledTimes(2)
    expect(contents(wrapper)).toHaveLength(1)
  })

  it('下まで行くと、続きを足す', async () => {
    fetchHashtagPosts.mockResolvedValueOnce(found([tagged({ id: 2 })], 'next'))
    fetchHashtagPosts.mockResolvedValueOnce(found([tagged({ id: 1 })]))
    const { wrapper } = await mountScreen(URL_PATH)

    wrapper.getComponent(InfiniteScroll).vm.$emit('load')
    await flushPromises()

    expect(fetchHashtagPosts).toHaveBeenLastCalledWith('読書会', 'next')
    expect(contents(wrapper)).toHaveLength(2)
  })

  it('読み直した投稿のいいねの状態で、前に覚えた古い状態を上書きする', async () => {
    fetchHashtagPosts.mockResolvedValue(found([tagged({ liked: true, likeCount: 3 })]))
    const { wrapper, router, pinia } = await mountScreen('/search')
    // ほかの画面で、いいねする前の状態を覚えている
    const likes = usePostLikeStore(pinia)
    likes.learn([tagged({ liked: false, likeCount: 2 })], likes.mark())

    await router.push(URL_PATH)
    await flushPromises()

    expect(wrapper.get('[data-test="like"]').attributes('aria-pressed')).toBe('true')
    expect(wrapper.get('[data-test="like-count"]').text()).toBe('3')
  })

  it('別のハッシュタグを押すと切り替わり、前の言葉の遅い返事は使わない', async () => {
    let finish: (page: Page) => void = () => {}
    fetchHashtagPosts.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
    fetchHashtagPosts.mockResolvedValue(found([post({ id: 9, content: '#SF の話' })]))
    const { wrapper, router, pinia } = await mountScreen(URL_PATH)

    await router.push('/hashtags/sf')
    await flushPromises()
    finish(found([tagged()]))
    await flushPromises()

    expect(fetchHashtagPosts).toHaveBeenLastCalledWith('sf', null)
    expect(contents(wrapper)).toEqual(['#SF の話'])
    const { usePageTitleStore } = await import('@/shared/layout/pageTitleStore')
    expect(usePageTitleStore(pinia).current).toEqual({ path: '/hashtags/sf', title: '#sf' })
  })

  it('同じ言葉の別の書き方へ移ったら、読み直さず、見出しは出したまま', async () => {
    const { router, pinia } = await mountScreen('/hashtags/sf')

    await router.push('/hashtags/SF')
    await flushPromises()

    expect(fetchHashtagPosts).toHaveBeenCalledTimes(1)
    const { usePageTitleStore } = await import('@/shared/layout/pageTitleStore')
    expect(usePageTitleStore(pinia).current).toEqual({ path: '/hashtags/SF', title: '#sf' })
  })

  describe('記事の知らせ', () => {
    checkArticleRenderErrors()
    it.each(['created', 'updated'] as const)(
      '%s は本文がnullでも例外を出さず一覧を読み直す',
      async (type) => {
        const { wrapper } = await mountScreen(URL_PATH)
        fetchHashtagPosts.mockResolvedValueOnce(
          found([tagged({ content: 'APIで読み直した #読書会' })]),
        )
        expect(() => emitPostEvent({ type, post: articlePost() })).not.toThrow()
        await flushPromises()
        expect(fetchHashtagPosts).toHaveBeenCalledTimes(2)
        expect(fetchHashtagPosts).toHaveBeenLastCalledWith('読書会', null)
        expect(contents(wrapper)).toEqual(['APIで読み直した #読書会'])
      },
    )

    it('deleted は読み直さず記事を外す', async () => {
      fetchHashtagPosts.mockResolvedValueOnce(found([articlePost()]))
      const { wrapper } = await mountScreen(URL_PATH)
      expect(wrapper.findAll('article')).toHaveLength(1)
      emitPostEvent({ type: 'deleted', id: 1 })
      await flushPromises()
      expect(wrapper.findAll('article')).toHaveLength(0)
      expect(wrapper.text()).toContain('#読書会 の投稿はまだありません')
      expect(fetchHashtagPosts).toHaveBeenCalledTimes(1)
    })
  })

  describe('投稿の知らせ', () => {
    it('このハッシュタグの付いた投稿を作ったら、一番上に足す', async () => {
      const { wrapper } = await mountScreen(URL_PATH)

      emitPostEvent({ type: 'created', post: post({ id: 2, content: '新しい #読書会' }) })
      await flushPromises()

      expect(contents(wrapper)).toEqual(['新しい #読書会', '今日の一冊 #読書会'])
      expect(fetchHashtagPosts).toHaveBeenCalledTimes(1)
    })

    it('付いていない投稿は足さない', async () => {
      const { wrapper } = await mountScreen(URL_PATH)

      emitPostEvent({ type: 'created', post: post({ id: 2, content: '#読書会以外 の話' }) })
      await flushPromises()

      expect(contents(wrapper)).toEqual(['今日の一冊 #読書会'])
    })

    it.each([
      ['読み込み中', () => new Promise<Page>(() => {})],
      ['失敗', () => Promise.reject<Page>(new Error('x'))],
    ])('%sのときに作ったら、読み直す', async (_name, first) => {
      fetchHashtagPosts.mockImplementationOnce(first)
      await mountScreen(URL_PATH)

      emitPostEvent({ type: 'created', post: tagged({ id: 2 }) })
      await flushPromises()

      expect(fetchHashtagPosts).toHaveBeenCalledTimes(2)
    })

    it('直した投稿は、入れ替える', async () => {
      const { wrapper } = await mountScreen(URL_PATH)

      emitPostEvent({ type: 'updated', post: tagged({ content: '直した #読書会' }) })
      await flushPromises()

      expect(contents(wrapper)).toEqual(['直した #読書会'])
    })

    it('直してハッシュタグが外れたら、一覧から消す', async () => {
      const { wrapper } = await mountScreen(URL_PATH)

      emitPostEvent({ type: 'updated', post: tagged({ content: '外した' }) })
      await flushPromises()

      expect(contents(wrapper)).toEqual([])
      expect(wrapper.text()).toContain('#読書会 の投稿はまだありません')
    })

    it('消した投稿は、一覧から消す', async () => {
      const { wrapper } = await mountScreen(URL_PATH)

      emitPostEvent({ type: 'deleted', id: 1 })
      await flushPromises()

      expect(contents(wrapper)).toEqual([])
    })
  })
})
