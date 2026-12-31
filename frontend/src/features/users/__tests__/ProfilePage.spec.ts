import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import * as booksApi from '@/features/books/booksApi'
import * as bookshelfApi from '@/features/bookshelf/bookshelfApi'
import * as followApi from '@/features/follows/followApi'
import { emitPostEvent } from '@/features/posts/postEvents'
import * as timelineApi from '@/features/timeline/timelineApi'
import * as usersApi from '@/features/users/usersApi'
import { ApiError, NETWORK_ERROR_MESSAGE } from '@/shared/api/errors'
import { usePageTitleStore } from '@/shared/layout/pageTitleStore'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { body, click, mountScreen } from '../../../shared/__tests__/mountScreen'
import { book, entry } from '../../books/__tests__/fixtures'
import { post } from '../../posts/__tests__/fixtures'
import { expectReposts, mockRepostRequests } from '../../posts/__tests__/repostHelpers'
import { repostRowCases } from '../../posts/__tests__/repostRowCases'
import InfiniteScroll from '@/shared/InfiniteScroll.vue'
import type { Post } from '@/features/posts/postsApi'
import type { CursorPage } from '@/shared/useCursorList'
import { articleCard, articlePost } from '../../articles/__tests__/fixtures'
import { deferred } from '../../events/__tests__/myEventsFixtures'
import * as likeApi from '@/features/likes/likeApi'
import { checkArticleRenderErrors } from '../../articles/__tests__/renderErrors'

const { fetchUserArticles } = vi.hoisted(() => ({
  fetchUserArticles:
    vi.fn<(username: string, cursor: string | null) => Promise<CursorPage<Post>>>(),
}))
vi.mock('@/features/articles/articlesApi', () => ({ fetchUserArticles }))
// 「下書き（3件）」を押すと、下書きの一覧へ移る
const { fetchArticleDrafts } = vi.hoisted(() => ({
  fetchArticleDrafts: vi.fn<() => Promise<unknown[]>>(),
}))
vi.mock('@/features/articles/articleDraftsApi', () => ({ fetchArticleDrafts }))

vi.mock('@/features/books/booksApi')
vi.mock('@/features/bookshelf/bookshelfApi')
vi.mock('@/features/follows/followApi')
vi.mock('@/features/timeline/timelineApi')
vi.mock('@/features/users/usersApi')

const profile = (values: Partial<usersApi.UserProfile> = {}): usersApi.UserProfile => ({
  id: 1,
  username: 'taro',
  displayName: '山田 太郎',
  iconUrl: null,
  isMe: true,
  following: false,
  followedBy: false,
  bio: null,
  joinedAt: '2026-12-01T00:00:00.000Z',
  readCount: 25,
  followingCount: 12,
  followerCount: 34,
  draftCount: 0,
  ...values,
})
const shelf = (items: bookshelfApi.BookshelfEntry[], nextCursor: string | null = null) => ({
  items,
  nextCursor,
})
const posts = (items: Post[], nextCursor: string | null = null) => ({
  items: items.map((item) => ({ kind: 'post' as const, post: item })),
  nextCursor,
})
const hanako = { id: 2, username: 'hanako', displayName: '花子', iconUrl: null }
const repostRow = (target: ReturnType<typeof post>, id: number): timelineApi.TimelineItem => ({
  kind: 'repost',
  post: target,
  repostedBy: { id, username: `reader${id}`, displayName: `読者${id}`, iconUrl: null },
  repostedAt: '2026-12-30T20:00:00Z',
})
const mine = entry({ status: 'read', rating: 4, review: '後半の展開に驚いた。', isPublic: false })

describe('プロフィール（S-05）', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    stubBrowserForVuetify()
    vi.mocked(usersApi.fetchProfile).mockResolvedValue(profile())
    vi.mocked(bookshelfApi.fetchShelf).mockResolvedValue(shelf([mine]))
    vi.mocked(timelineApi.fetchUserPosts).mockResolvedValue(posts([]))
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    Reflect.deleteProperty(HTMLElement.prototype, 'scrollHeight')
    Reflect.deleteProperty(HTMLElement.prototype, 'clientHeight')
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  describe('記事タブ', () => {
    checkArticleRenderErrors()
    const page = (
      items: Post[] = [articlePost()],
      nextCursor: string | null = null,
    ): CursorPage<Post> => ({ items, nextCursor })
    beforeEach(() => fetchUserArticles.mockResolvedValue(page()))
    afterEach(() => vi.restoreAllMocks())

    it.each([1, 3, 20])('自分の下書きが %i件なら、一覧の上に「下書き（n件）」', async (count) => {
      vi.mocked(usersApi.fetchProfile).mockResolvedValue(profile({ draftCount: count }))
      const { wrapper } = await mountScreen('/users/taro?tab=articles')
      const link = wrapper.get('[data-test="draft-count"]')
      expect(link.text()).toBe(`下書き（${count}件）`)
      expect(link.attributes('href')).toBe('/articles/drafts')
      expect(wrapper.get('#profile-tabpanel').element.contains(link.element)).toBe(true)
      expect(
        link.element.compareDocumentPosition(wrapper.get('article').element) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
    })

    it('記事が0件でも、下書きがあれば出す', async () => {
      fetchUserArticles.mockResolvedValue(page([]))
      vi.mocked(usersApi.fetchProfile).mockResolvedValue(profile({ draftCount: 3 }))
      const { wrapper } = await mountScreen('/users/taro?tab=articles')
      expect(wrapper.get('[data-test="draft-count"]').text()).toBe('下書き（3件）')
      expect(wrapper.text()).toContain('まだ記事がありません')
    })

    it('「下書き（3件）」を押すと、下書きの一覧へ移る', async () => {
      vi.mocked(usersApi.fetchProfile).mockResolvedValue(profile({ draftCount: 3 }))
      fetchArticleDrafts.mockResolvedValue([])
      const { router } = await mountScreen('/users/taro?tab=articles')
      await click('[data-test="draft-count"]')
      await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/articles/drafts'))
      await vi.waitFor(() => expect(fetchArticleDrafts).toHaveBeenCalled())
    })

    it.each([
      ['0件', { draftCount: 0 }],
      ['null', { draftCount: null }],
      ['他人', { draftCount: 3, isMe: false }],
    ] as const)('下書きの数は、%s では出さない', async (_name, values) => {
      vi.mocked(usersApi.fetchProfile).mockResolvedValue(profile(values))
      const { wrapper } = await mountScreen('/users/taro?tab=articles')
      expect(wrapper.find('[data-test="article-title"]').exists()).toBe(true)
      expect(wrapper.find('[data-test="draft-count"]').exists()).toBe(false)
      expect(wrapper.text()).not.toContain('下書き（')
    })

    it.each(['posts', 'bookshelf'])('下書きの数は、%s のタブでは出さない', async (tab) => {
      vi.mocked(usersApi.fetchProfile).mockResolvedValue(profile({ draftCount: 3 }))
      const { wrapper } = await mountScreen(`/users/taro?tab=${tab}`)
      expect(wrapper.find('[role="tabpanel"]').exists()).toBe(true)
      expect(wrapper.find('[data-test="draft-count"]').exists()).toBe(false)
    })

    it('タブの順は投稿・記事・本棚で、記事の URL を直接開くと記事だけを読む', async () => {
      const { wrapper } = await mountScreen('/users/taro?tab=articles')
      expect(wrapper.findAll('[role="tab"]').map((tab) => tab.text())).toEqual([
        '投稿',
        '記事',
        '本棚',
      ])
      expect(wrapper.get('#profile-tab-articles').attributes('aria-selected')).toBe('true')
      expect(wrapper.get('[role="tabpanel"]').attributes('aria-labelledby')).toBe(
        'profile-tab-articles',
      )
      expect(fetchUserArticles).toHaveBeenCalledExactlyOnceWith('taro', null)
      expect(timelineApi.fetchUserPosts).not.toHaveBeenCalled()
      expect(bookshelfApi.fetchShelf).not.toHaveBeenCalled()
      expect(wrapper.get('[data-test="article-title"]').text()).toBe(articleCard().title)
    })

    it('押すと replace で URL を替え、行き来しても一覧を読み直さない', async () => {
      const { router } = await mountScreen('/users/taro')
      const replace = vi.spyOn(router, 'replace')
      const push = vi.spyOn(router, 'push')
      await click('#profile-tab-articles')
      expect(router.currentRoute.value.query).toEqual({ tab: 'articles' })
      expect(replace).toHaveBeenCalledTimes(1)
      expect(push).not.toHaveBeenCalled()
      await click('#profile-tab-posts')
      await click('#profile-tab-articles')
      expect(fetchUserArticles).toHaveBeenCalledTimes(1)
      expect(timelineApi.fetchUserPosts).toHaveBeenCalledTimes(1)
    })

    it('本棚の絞り込みは記事へ行って戻っても残る', async () => {
      const { wrapper, router } = await mountScreen('/users/taro?tab=bookshelf&status=reading')
      await click('#profile-tab-articles')
      await click('#profile-tab-bookshelf')
      expect(router.currentRoute.value.query).toEqual({ tab: 'bookshelf', status: 'reading' })
      expect(wrapper.get('[data-test="filter-reading"]').attributes('aria-pressed')).toBe('true')
      expect(bookshelfApi.fetchShelf).toHaveBeenCalledTimes(1)
    })

    it('記事0件なら専用の文言', async () => {
      fetchUserArticles.mockResolvedValue(page([]))
      const { wrapper } = await mountScreen('/users/taro?tab=articles')
      expect(wrapper.text()).toContain('まだ記事がありません')
      expect(wrapper.find('article').exists()).toBe(false)
    })

    it('失敗したらもう一度読み込むで記事だけを再取得する', async () => {
      fetchUserArticles.mockRejectedValueOnce(
        new ApiError(500, 'INTERNAL_ERROR', NETWORK_ERROR_MESSAGE),
      )
      const { wrapper } = await mountScreen('/users/taro?tab=articles')
      expect(wrapper.get('[role="alert"]').text()).toBe('読み込みに失敗しました')
      expect(wrapper.get('[data-test="reload-articles"]').text()).toBe('もう一度読み込む')
      await click('[data-test="reload-articles"]')
      expect(fetchUserArticles).toHaveBeenCalledTimes(2)
      expect(wrapper.get('[data-test="article-title"]').text()).toBe(articleCard().title)
    })

    it('下まで行くと cursor の続きの記事を足す', async () => {
      fetchUserArticles
        .mockResolvedValueOnce(page([articlePost()], 'next'))
        .mockResolvedValueOnce(
          page([articlePost({ id: 2, article: articleCard({ title: '2つ目の記事' }) })]),
        )
      const { wrapper } = await mountScreen('/users/taro?tab=articles')
      wrapper.getComponent(InfiniteScroll).vm.$emit('load')
      await flushPromises()
      expect(fetchUserArticles).toHaveBeenLastCalledWith('taro', 'next')
      expect(wrapper.findAll('[data-test="article-title"]').map((title) => title.text())).toEqual([
        articleCard().title,
        '2つ目の記事',
      ])
    })

    it('続きを読むは記事の詳細へ進む', async () => {
      const { router } = await mountScreen('/users/taro?tab=articles')
      // このテストはリンクの遷移だけを見る。移動先の API は呼ばせない。
      router.beforeEach((to) => (to.path === '/posts/1' ? false : undefined))
      const push = vi.spyOn(router, 'push')
      await click('[data-test="read-more"]')
      expect(push).toHaveBeenCalledTimes(1)
      expect(push.mock.calls[0]?.[0]).toBe('/posts/1')
    })

    it('人が変わったら記事を忘れて読み直す', async () => {
      const { wrapper, router } = await mountScreen('/users/taro?tab=articles')
      fetchUserArticles.mockResolvedValueOnce(
        page([articlePost({ id: 2, article: articleCard({ title: '花子の記事' }) })]),
      )
      vi.mocked(usersApi.fetchProfile).mockResolvedValueOnce(profile({ ...hanako, isMe: false }))
      await router.push('/users/hanako?tab=articles')
      await flushPromises()
      expect(fetchUserArticles).toHaveBeenLastCalledWith('hanako', null)
      expect(wrapper.findAll('[data-test="article-title"]').map((title) => title.text())).toEqual([
        '花子の記事',
      ])
    })

    it('前の人の遅い記事の返事は、次の人の画面に出さない', async () => {
      const old = deferred<CursorPage<Post>>()
      fetchUserArticles.mockReturnValueOnce(old.promise)
      const { wrapper, router } = await mountScreen('/users/taro?tab=articles')
      vi.mocked(usersApi.fetchProfile).mockResolvedValueOnce(profile({ ...hanako, isMe: false }))
      fetchUserArticles.mockResolvedValueOnce(
        page([articlePost({ id: 2, article: articleCard({ title: '次の人の公開記事' }) })]),
      )
      await router.push('/users/hanako?tab=articles')
      await flushPromises()
      old.resolve(page([articlePost({ article: articleCard({ title: '前の人の限定記事' }) })]))
      await flushPromises()
      expect(fetchUserArticles).toHaveBeenLastCalledWith('hanako', null)
      expect(wrapper.findAll('[data-test="article-title"]').map((title) => title.text())).toEqual([
        '次の人の公開記事',
      ])
      expect(wrapper.text()).not.toContain('前の人の限定記事')
    })

    it('削除の知らせで投稿・記事の両方から消す', async () => {
      vi.mocked(timelineApi.fetchUserPosts).mockResolvedValueOnce(posts([articlePost()]))
      const { wrapper } = await mountScreen('/users/taro')
      await click('#profile-tab-articles')
      expect(wrapper.findAll('article')).toHaveLength(1)
      emitPostEvent({ type: 'deleted', id: 1 })
      await flushPromises()
      expect(wrapper.text()).toContain('まだ記事がありません')
      await click('#profile-tab-posts')
      expect(wrapper.findAll('article')).toHaveLength(0)
      expect(wrapper.text()).toContain('まだ投稿がありません')
    })

    it('更新の知らせは記事タブのカードにも反映する', async () => {
      const { wrapper } = await mountScreen('/users/taro?tab=articles')
      emitPostEvent({
        type: 'updated',
        post: articlePost({ article: articleCard({ title: '直した記事' }) }),
      })
      await flushPromises()
      expect(wrapper.get('[data-test="article-title"]').text()).toBe('直した記事')
      expect(fetchUserArticles).toHaveBeenCalledTimes(1)
    })

    it('別の人を読み直した値でいいね・リポストの色と数を覚え直す', async () => {
      mockRepostRequests()
      vi.spyOn(likeApi, 'likePost').mockResolvedValue({ liked: true, likeCount: 3 })
      fetchUserArticles.mockResolvedValueOnce(page([articlePost({ likeCount: 2, repostCount: 2 })]))
      const { wrapper, router } = await mountScreen('/users/taro?tab=articles')
      await click('[data-test="like"]')
      await click('[data-test="repost"]')
      expect(wrapper.get('[data-test="like"]').attributes('aria-pressed')).toBe('true')
      expectReposts(wrapper, 3, true)
      fetchUserArticles.mockResolvedValueOnce(
        page([articlePost({ liked: false, likeCount: 8, reposted: false, repostCount: 9 })]),
      )
      await router.push('/users/hanako?tab=articles')
      await flushPromises()
      expect(wrapper.get('[data-test="like"]').attributes('aria-pressed')).toBe('false')
      expect(wrapper.get('[data-test="like-count"]').text()).toBe('8')
      expectReposts(wrapper, 9, false)
    })

    it('続きを待つ間に押したいいね・リポストを古い返事で戻さない', async () => {
      mockRepostRequests()
      vi.spyOn(likeApi, 'likePost').mockResolvedValue({ liked: true, likeCount: 3 })
      fetchUserArticles.mockResolvedValueOnce(
        page([articlePost({ likeCount: 2, repostCount: 2 })], 'next'),
      )
      const { wrapper } = await mountScreen('/users/taro?tab=articles')
      const pending = deferred<CursorPage<Post>>()
      fetchUserArticles.mockReturnValueOnce(pending.promise)
      wrapper.getComponent(InfiniteScroll).vm.$emit('load')
      await flushPromises()
      await click('[data-test="like"]')
      await click('[data-test="repost"]')
      pending.resolve(page([articlePost({ likeCount: 2, repostCount: 2 })]))
      await flushPromises()
      expect(
        wrapper.findAll('[data-test="like"]').map((button) => button.attributes('aria-pressed')),
      ).toEqual(['true', 'true'])
      expect(wrapper.findAll('[data-test="like-count"]').map((button) => button.text())).toEqual([
        '3',
        '3',
      ])
      expectReposts(wrapper, 3, true, 2)
    })
  })

  describe('リポストのボタン', () => {
    beforeEach(() => mockRepostRequests())
    afterEach(() => vi.restoreAllMocks())
    it('投稿タブで読み直した値を使い、覚えていた色と数を上書きする', async () => {
      vi.mocked(timelineApi.fetchUserPosts).mockResolvedValue(posts([post({ repostCount: 2 })]))
      const { wrapper, router } = await mountScreen('/users/taro')
      await click('[data-test="repost"]')
      expectReposts(wrapper, 3, true)
      vi.mocked(timelineApi.fetchUserPosts).mockResolvedValue(posts([post({ repostCount: 8 })]))
      await router.push('/users/hanako')
      await flushPromises()
      expect(timelineApi.fetchUserPosts).toHaveBeenLastCalledWith('hanako', null)
      expectReposts(wrapper, 8, false)
    })
    it('投稿の続きを読み始めてから押した分は古い値で戻さない', async () => {
      vi.mocked(timelineApi.fetchUserPosts).mockResolvedValueOnce(posts([post()], 'next'))
      const { wrapper } = await mountScreen('/users/taro')
      let finish!: (value: ReturnType<typeof posts>) => void
      vi.mocked(timelineApi.fetchUserPosts).mockReturnValueOnce(
        new Promise((resolve) => {
          finish = resolve
        }),
      )
      wrapper.getComponent(InfiniteScroll).vm.$emit('load')
      await click('[data-test="repost"]')
      finish(posts([post()]))
      await flushPromises()
      expect(timelineApi.fetchUserPosts).toHaveBeenLastCalledWith('taro', 'next')
      expectReposts(wrapper, 3, true, 2)
    })
  })

  describe('リポストの行', () => {
    repostRowCases({
      mount: () => mountScreen('/users/taro'),
      setPage: (value) => vi.mocked(timelineApi.fetchUserPosts).mockResolvedValue(value),
      readCount: () => vi.mocked(timelineApi.fetchUserPosts).mock.calls.length,
      row: repostRow,
    })
    it('自分のプロフィールの投稿ではリポストしましたと出す', async () => {
      vi.mocked(timelineApi.fetchUserPosts).mockResolvedValue({
        items: [repostRow(post(), 1)],
        nextCursor: null,
      })
      const { wrapper } = await mountScreen('/users/taro')
      expect(wrapper.get('#profile-tab-posts').attributes('aria-selected')).toBe('true')
      expect(wrapper.get('[data-test="reposted-by"]').text()).toBe('リポストしました')
      expect(wrapper.get('[data-test="reposted-by"]').attributes('href')).toBe('/users/reader1')
    })
  })

  // jsdom は高さを測らないので、「全部の高さ」と「見えている高さ」を決めて渡す
  function stubTextHeight(full: number, shown: number) {
    for (const [name, value] of [
      ['scrollHeight', full],
      ['clientHeight', shown],
    ] as const) {
      Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get: () => value })
    }
  }

  it('名前・登録した月・読了の冊数と、本棚の一覧を出し、見出しに名前を入れる', async () => {
    const { wrapper, pinia } = await mountScreen('/users/taro?tab=bookshelf')

    expect(usersApi.fetchProfile).toHaveBeenCalledWith('taro')
    expect(bookshelfApi.fetchShelf).toHaveBeenCalledWith('taro', 'all', null)
    const text = wrapper.text()
    for (const part of [
      '山田 太郎',
      '@taro',
      '2026年12月から利用しています',
      '読了 25冊',
      '星を継ぐもの',
      'J・P・ホーガン',
      '後半の展開に驚いた。',
    ]) {
      expect(text).toContain(part)
    }
    expect(wrapper.get('[data-test="entry"]').text()).toContain('読了')
    expect(wrapper.find('[role="img"][aria-label="星4つ"]').exists()).toBe(true)
    expect(wrapper.find('[aria-label="自分だけ"]').exists()).toBe(true)
    expect(usePageTitleStore(pinia).current).toEqual({ path: '/users/taro', title: '山田 太郎' })
  })

  it('表紙を付けた記録は画像、ほかは色カードを出す', async () => {
    vi.mocked(bookshelfApi.fetchShelf).mockResolvedValue(
      shelf([entry({ id: 2, coverUrl: 'http://127.0.0.1:9091/covers/a.webp' }), mine]),
    )

    const { wrapper } = await mountScreen('/users/taro?tab=bookshelf')

    const [withCover, without] = wrapper.findAll('[data-test="entry"]')
    expect(withCover!.get('img').attributes('src')).toBe('http://127.0.0.1:9091/covers/a.webp')
    expect(without!.find('img').exists()).toBe(false)
  })

  it('自己紹介があれば出す', async () => {
    vi.mocked(usersApi.fetchProfile).mockResolvedValue(profile({ bio: 'SF が好きです' }))

    const { wrapper } = await mountScreen('/users/taro?tab=bookshelf')

    expect(wrapper.text()).toContain('SF が好きです')
  })

  it('絞り込みは URL の status。知らない値は「すべて」', async () => {
    const { wrapper, router } = await mountScreen('/users/taro?tab=bookshelf&status=finished')
    expect(bookshelfApi.fetchShelf).toHaveBeenLastCalledWith('taro', 'all', null)
    const pressed = () => wrapper.get('[aria-pressed="true"]').text()
    expect(pressed()).toBe('すべて')

    await click('[data-test="filter-reading"]')

    expect(router.currentRoute.value.query).toEqual({ tab: 'bookshelf', status: 'reading' })
    expect(bookshelfApi.fetchShelf).toHaveBeenLastCalledWith('taro', 'reading', null)
    expect(pressed()).toBe('読書中')
    expect(usersApi.fetchProfile).toHaveBeenCalledTimes(1)
  })

  it('「読了 25冊」を押すと、「読了」に絞る', async () => {
    const { router } = await mountScreen('/users/taro?tab=bookshelf')

    await click('[data-test="read-count"]')

    expect(router.currentRoute.value.query.status).toBe('read')
  })

  it('3行に収まらない感想は、押すと全部出る', async () => {
    stubTextHeight(120, 60)
    await mountScreen('/users/taro?tab=bookshelf')
    const review = () => body().get('[data-test="review"]')
    expect(review().classes()).toContain('clamped')
    expect(review().attributes()).toMatchObject({ role: 'button', 'aria-expanded': 'false' })

    await click('[data-test="review"]')

    expect(review().classes()).not.toContain('clamped')
    expect(review().attributes('aria-expanded')).toBe('true')
  })

  it('3行に収まる短い感想は、押せる形にしない', async () => {
    stubTextHeight(40, 40)

    await mountScreen('/users/taro?tab=bookshelf')

    const review = body().get('[data-test="review"]')
    expect(review.element.tagName).toBe('P')
    const attributes = review.attributes()
    expect(attributes.role).toBeUndefined()
    expect(attributes.tabindex).toBeUndefined()
  })

  async function saveFirstEntry(path: string) {
    const mounted = await mountScreen(path)
    await click('[data-test="open-entry"]')
    await body().get('[role="dialog"] form').trigger('submit')
    await flushPromises()
    return mounted
  }

  it('自分の本を押すと、その記録でモーダルを開く。保存すると、その本だけ書き換えて、冊数を読み直す', async () => {
    vi.mocked(bookshelfApi.saveEntry).mockResolvedValue({ ...mine, review: '書き直した感想' })

    const { wrapper } = await saveFirstEntry('/users/taro?tab=bookshelf')

    expect(bookshelfApi.saveEntry).toHaveBeenCalledWith(
      book.id,
      expect.objectContaining({ review: '後半の展開に驚いた。' }),
    )
    expect(booksApi.fetchBook).not.toHaveBeenCalled()
    expect(wrapper.get('[data-test="entry"]').text()).toContain('書き直した感想')
    expect(usersApi.fetchProfile).toHaveBeenCalledTimes(2)
    // 一覧は読み直さない（下まで見ていた位置が、先頭の20件に戻らないように）
    expect(bookshelfApi.fetchShelf).toHaveBeenCalledTimes(1)
  })

  it('絞り込み中に状態を変えた本は、一覧から抜く', async () => {
    vi.mocked(bookshelfApi.saveEntry).mockResolvedValue({ ...mine, status: 'reading' })

    const { wrapper } = await saveFirstEntry('/users/taro?tab=bookshelf&status=read')

    expect(wrapper.find('[data-test="entry"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('読了の本はまだありません')
  })

  it('本棚から外した本は、一覧から抜く。続きがある間は、空の文言を出さない', async () => {
    vi.mocked(bookshelfApi.fetchShelf).mockResolvedValue(shelf([mine], 'next'))
    vi.mocked(bookshelfApi.removeEntry).mockResolvedValue()
    const { wrapper } = await mountScreen('/users/taro?tab=bookshelf')

    await click('[data-test="open-entry"]')
    await click('[data-test="remove"]')
    await click('[data-test="confirm"]')

    expect(wrapper.find('[data-test="entry"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('まだ')
    expect(usersApi.fetchProfile).toHaveBeenCalledTimes(2)
  })

  it('保存できたあとの読み直しに失敗しても、画面は残す', async () => {
    vi.mocked(bookshelfApi.saveEntry).mockResolvedValue(mine)
    vi.mocked(usersApi.fetchProfile)
      .mockResolvedValueOnce(profile())
      .mockRejectedValue(new ApiError(null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE))

    const { wrapper } = await saveFirstEntry('/users/taro?tab=bookshelf')

    expect(wrapper.text()).toContain('2026年12月から利用しています')
    expect(wrapper.text()).not.toContain('読み込みに失敗しました')
  })

  it.each([
    ['want_to_read', '読みたい本はまだありません'],
    ['reading', '読書中の本はまだありません'],
    ['read', '読了の本はまだありません'],
  ])('絞り込み（%s）で0件なら「%s」', async (status, message) => {
    vi.mocked(bookshelfApi.fetchShelf).mockResolvedValue(shelf([]))

    const { wrapper } = await mountScreen(`/users/taro?tab=bookshelf&status=${status}`)

    expect(wrapper.text()).toContain(message)
    expect(wrapper.text()).not.toContain('まだ本棚に本がありません')
    expect(wrapper.text()).not.toContain('本を探す')
  })

  it('他の人の本を押すと、本のページへ', async () => {
    vi.mocked(usersApi.fetchProfile).mockResolvedValue(profile({ username: 'hanako', isMe: false }))
    const { router } = await mountScreen('/users/hanako?tab=bookshelf')

    await click('[data-test="open-entry"]')

    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe(`/books/${book.id}`))
  })

  it('自分の本棚が空なら、「本を探す」を出す', async () => {
    vi.mocked(bookshelfApi.fetchShelf).mockResolvedValue(shelf([]))

    const { wrapper } = await mountScreen('/users/taro?tab=bookshelf')

    expect(wrapper.text()).toContain('まだ本棚に本がありません。検索から本を探してみましょう')
    expect(wrapper.get('a[href="/search?tab=books"]').text()).toBe('本を探す')
  })

  it('他の人の本棚が空なら、文言だけ', async () => {
    vi.mocked(usersApi.fetchProfile).mockResolvedValue(profile({ username: 'hanako', isMe: false }))
    vi.mocked(bookshelfApi.fetchShelf).mockResolvedValue(shelf([]))

    const { wrapper } = await mountScreen('/users/hanako?tab=bookshelf')

    expect(wrapper.text()).toContain('まだ本棚に本がありません')
    expect(wrapper.text()).not.toContain('本を探す')
  })

  it('いない人は「このアカウントは存在しません」', async () => {
    const notFound = new ApiError(404, 'USER_NOT_FOUND', 'このアカウントは存在しません')
    vi.mocked(usersApi.fetchProfile).mockRejectedValue(notFound)
    vi.mocked(bookshelfApi.fetchShelf).mockRejectedValue(notFound)

    const { wrapper } = await mountScreen('/users/nobody?tab=bookshelf')

    expect(wrapper.text()).toContain('このアカウントは存在しません')
    expect(wrapper.find('[data-test="filter-all"]').exists()).toBe(false)
  })

  it('読み込みに失敗したら、もう一度読み込める', async () => {
    vi.mocked(usersApi.fetchProfile).mockRejectedValueOnce(
      new ApiError(null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE),
    )
    const { wrapper } = await mountScreen('/users/taro?tab=bookshelf')
    expect(wrapper.text()).toContain('読み込みに失敗しました')

    await click('[data-test="reload"]')

    expect(wrapper.text()).toContain('2026年12月から利用しています')
  })

  it('別の人の URL に変わったら、読み直す', async () => {
    const { router } = await mountScreen('/users/taro?tab=bookshelf')

    await router.push('/users/hanako?tab=bookshelf')
    await flushPromises()

    expect(usersApi.fetchProfile).toHaveBeenLastCalledWith('hanako')
    expect(bookshelfApi.fetchShelf).toHaveBeenLastCalledWith('hanako', 'all', null)
  })

  describe('フォロー', () => {
    const other = (values: Partial<usersApi.UserProfile> = {}) =>
      profile({ id: 2, username: 'hanako', displayName: '花子', isMe: false, ...values })
    const count = (wrapper: Awaited<ReturnType<typeof mountScreen>>['wrapper'], name: string) =>
      wrapper.get(`a[href="/users/hanako/${name}"]`).text().replace(/\s+/g, ' ')

    it('人数は、一覧（S-07）へのリンク', async () => {
      vi.mocked(usersApi.fetchProfile).mockResolvedValue(other())

      const { wrapper } = await mountScreen('/users/hanako')

      expect(count(wrapper, 'following')).toBe('12 フォロー')
      expect(count(wrapper, 'followers')).toBe('34 フォロワー')
    })

    it('他の人にはボタンを出し、押すとフォロワーの数がすぐ増える', async () => {
      vi.mocked(usersApi.fetchProfile).mockResolvedValue(other())
      vi.mocked(followApi.followUser).mockReturnValue(new Promise(() => {}))
      const { wrapper } = await mountScreen('/users/hanako')
      expect(wrapper.text()).not.toContain('フォローされています')

      await click('button[aria-label="フォローする（@hanako）"]')

      expect(count(wrapper, 'followers')).toBe('35 フォロワー')
      expect(wrapper.find('button[aria-label="フォロー中（@hanako）"]').exists()).toBe(true)
    })

    it('相手がフォローしていれば「フォローされています」と「フォローバック」', async () => {
      vi.mocked(usersApi.fetchProfile).mockResolvedValue(other({ followedBy: true }))

      const { wrapper } = await mountScreen('/users/hanako')

      expect(wrapper.text()).toContain('フォローされています')
      expect(wrapper.find('button[aria-label="フォローバック（@hanako）"]').exists()).toBe(true)
    })

    it('自分のプロフィールにはボタンを出さない', async () => {
      const { wrapper } = await mountScreen('/users/taro')

      expect(wrapper.find('button[aria-label*="（@taro）"]').exists()).toBe(false)
    })
  })

  describe('タブ', () => {
    const tab = (name: string) => body().get(`#profile-tab-${name}`)
    const selected = () => body().get('[role="tab"][aria-selected="true"]').text()

    it('はじめは「投稿」。本棚は、まだ読まない', async () => {
      vi.mocked(timelineApi.fetchUserPosts).mockResolvedValue(
        posts([post({ content: '一つめの投稿' })]),
      )

      const { wrapper } = await mountScreen('/users/taro')

      expect(selected()).toBe('投稿')
      expect(timelineApi.fetchUserPosts).toHaveBeenCalledWith('taro', null)
      expect(bookshelfApi.fetchShelf).not.toHaveBeenCalled()
      expect(wrapper.get('article').text()).toContain('一つめの投稿')
      expect(wrapper.find('[data-test="filter-all"]').exists()).toBe(false)
    })

    it('?tab=bookshelf は本棚。投稿は、まだ読まない', async () => {
      await mountScreen('/users/taro?tab=bookshelf')

      expect(selected()).toBe('本棚')
      expect(timelineApi.fetchUserPosts).not.toHaveBeenCalled()
    })

    it('行き来しても読み直さない。本棚の絞り込みも残る', async () => {
      const { router } = await mountScreen('/users/taro?tab=bookshelf&status=read')

      await tab('posts').trigger('click')
      await flushPromises()
      expect(router.currentRoute.value.query).toEqual({})
      await tab('bookshelf').trigger('click')
      await flushPromises()

      expect(router.currentRoute.value.query).toEqual({ tab: 'bookshelf', status: 'read' })
      await tab('posts').trigger('click')
      await flushPromises()
      expect(timelineApi.fetchUserPosts).toHaveBeenCalledTimes(1)
      expect(bookshelfApi.fetchShelf).toHaveBeenCalledTimes(1)
      expect(usersApi.fetchProfile).toHaveBeenCalledTimes(1)
    })

    it('「読了 25冊」は、「本棚」タブの「読了」を開く', async () => {
      const { router } = await mountScreen('/users/taro')

      await click('[data-test="read-count"]')

      expect(router.currentRoute.value.query).toEqual({ tab: 'bookshelf', status: 'read' })
      expect(bookshelfApi.fetchShelf).toHaveBeenCalledWith('taro', 'read', null)
      expect(selected()).toBe('本棚')
    })

    it('別の人に変わったら、両方の一覧を忘れて読み直す', async () => {
      const { router } = await mountScreen('/users/taro?tab=bookshelf')
      await tab('posts').trigger('click')
      await flushPromises()

      await router.push('/users/hanako')
      await flushPromises()
      await tab('bookshelf').trigger('click')
      await flushPromises()

      expect(timelineApi.fetchUserPosts).toHaveBeenLastCalledWith('hanako', null)
      expect(bookshelfApi.fetchShelf).toHaveBeenLastCalledWith('hanako', 'all', null)
    })

    it('別の人の本棚には、前の人の絞り込みを持ち越さない', async () => {
      const { router } = await mountScreen('/users/taro?tab=bookshelf&status=read')

      await router.push('/users/hanako')
      await flushPromises()
      await tab('bookshelf').trigger('click')
      await flushPromises()

      expect(router.currentRoute.value.query.status).toBe('all')
      expect(bookshelfApi.fetchShelf).toHaveBeenLastCalledWith('hanako', 'all', null)
    })

    it('遅れて届いた前の人の投稿は出さない', async () => {
      let answer: (value: ReturnType<typeof posts>) => void = () => {}
      vi.mocked(timelineApi.fetchUserPosts).mockReturnValueOnce(
        new Promise((resolve) => (answer = resolve)),
      )
      const { wrapper, router } = await mountScreen('/users/taro')

      await router.push('/users/hanako')
      await flushPromises()
      answer(posts([post({ content: '前の人の投稿' })]))
      await flushPromises()

      expect(wrapper.text()).not.toContain('前の人の投稿')
      expect(wrapper.text()).toContain('まだ投稿がありません')
    })

    it('投稿の読み込みに失敗したら、もう一度読み込める', async () => {
      vi.mocked(timelineApi.fetchUserPosts).mockRejectedValueOnce(
        new ApiError(null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE),
      )
      const { wrapper } = await mountScreen('/users/taro')
      expect(wrapper.text()).toContain('読み込みに失敗しました')

      await click('[data-test="reload-posts"]')

      expect(wrapper.text()).toContain('まだ投稿がありません')
    })

    // #41 で、読み直したあとに一覧が空のままになる不具合があった
    it.each([
      ['/users/taro', () => timelineApi.fetchUserPosts],
      ['/users/taro?tab=bookshelf', () => bookshelfApi.fetchShelf],
    ])('プロフィールの読み直し（%s）は、今のタブの一覧も読み直す', async (path, list) => {
      vi.mocked(usersApi.fetchProfile).mockRejectedValueOnce(
        new ApiError(null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE),
      )
      const { wrapper } = await mountScreen(path)

      await click('[data-test="reload"]')

      expect(list()).toHaveBeenCalledTimes(2)
      expect(wrapper.find('[role="tabpanel"] .v-skeleton-loader').exists()).toBe(false)
      expect(wrapper.get('[role="tabpanel"]').text()).not.toBe('')
    })

    it('自分には「プロフィールを編集」を出す', async () => {
      const { wrapper } = await mountScreen('/users/taro')

      expect(wrapper.get('a[href="/settings/profile"]').text()).toBe('プロフィールを編集')
    })

    it('他の人には出さない', async () => {
      vi.mocked(usersApi.fetchProfile).mockResolvedValue(
        profile({ id: 2, username: 'hanako', isMe: false }),
      )

      const { wrapper } = await mountScreen('/users/hanako')

      expect(wrapper.find('a[href="/settings/profile"]').exists()).toBe(false)
    })
  })

  describe('「投稿」の一覧に、作った・直した・消した投稿を反映する', () => {
    const contents = (wrapper: Awaited<ReturnType<typeof mountScreen>>['wrapper']) =>
      wrapper.findAll('[data-test="content"]').map((item) => item.text())
    const first = post({ id: 1, content: '一つめ' })
    beforeEach(() => {
      vi.mocked(timelineApi.fetchUserPosts).mockResolvedValue(posts([first]))
    })

    it('自分のプロフィールでは、作った投稿が一番上に出る。直す・消すも反映する', async () => {
      const { wrapper } = await mountScreen('/users/Taro')

      emitPostEvent({ type: 'created', post: post({ id: 2, content: '二つめ' }) })
      await flushPromises()
      expect(contents(wrapper)).toEqual(['二つめ', '一つめ'])

      emitPostEvent({ type: 'updated', post: { ...first, content: '直した' } })
      await flushPromises()
      expect(contents(wrapper)).toEqual(['二つめ', '直した'])

      emitPostEvent({ type: 'deleted', id: 2 })
      await flushPromises()
      expect(contents(wrapper)).toEqual(['直した'])
    })

    it('消して0件でも、続きがある間は空の文言を出さない', async () => {
      vi.mocked(timelineApi.fetchUserPosts).mockResolvedValue(posts([first], 'next'))
      const { wrapper } = await mountScreen('/users/taro')

      emitPostEvent({ type: 'deleted', id: 1 })
      await flushPromises()

      expect(wrapper.text()).not.toContain('まだ投稿がありません')
    })

    it('他の人のプロフィールには、作った投稿を出さない', async () => {
      vi.mocked(usersApi.fetchProfile).mockResolvedValue(
        profile({ id: 2, username: 'hanako', isMe: false }),
      )
      vi.mocked(timelineApi.fetchUserPosts).mockResolvedValue(
        posts([post({ author: hanako, content: '花子の投稿', mine: false })]),
      )
      const { wrapper } = await mountScreen('/users/hanako')

      emitPostEvent({ type: 'created', post: post({ id: 2, content: '自分の投稿' }) })
      await flushPromises()

      expect(contents(wrapper)).toEqual(['花子の投稿'])
    })

    // 送っている間に人が替わると、前の人の投稿の知らせが届くことがある
    it('自分のプロフィールでも、書いた人が違う投稿は出さない', async () => {
      const { wrapper } = await mountScreen('/users/taro')

      emitPostEvent({ type: 'created', post: post({ id: 2, author: hanako, content: 'ほか' }) })
      await flushPromises()

      expect(contents(wrapper)).toEqual(['一つめ'])
    })

    it('読み込みに失敗していたら、読み直す', async () => {
      vi.mocked(timelineApi.fetchUserPosts)
        .mockRejectedValueOnce(new ApiError(null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE))
        .mockResolvedValue(posts([first]))
      const { wrapper } = await mountScreen('/users/taro')

      emitPostEvent({ type: 'created', post: post({ id: 2 }) })
      await flushPromises()

      expect(timelineApi.fetchUserPosts).toHaveBeenCalledTimes(2)
      expect(contents(wrapper)).toEqual(['一つめ'])
    })

    it('まだ読んでいなければ、何もしない', async () => {
      await mountScreen('/users/taro?tab=bookshelf')

      emitPostEvent({ type: 'created', post: post({ id: 2 }) })
      await flushPromises()

      expect(timelineApi.fetchUserPosts).not.toHaveBeenCalled()
    })
  })
})
