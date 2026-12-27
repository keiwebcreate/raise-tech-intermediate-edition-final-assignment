import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import * as booksApi from '@/features/books/booksApi'
import * as bookshelfApi from '@/features/bookshelf/bookshelfApi'
import { useComposerStore } from '@/features/posts/composerStore'
import * as likeApi from '@/features/likes/likeApi'
import { emitPostEvent } from '@/features/posts/postEvents'
import * as postsApi from '@/features/posts/postsApi'
import { ApiError, NETWORK_ERROR_MESSAGE } from '@/shared/api/errors'
import InfiniteScroll from '@/shared/InfiniteScroll.vue'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { body, click, mountScreen } from '../../../shared/__tests__/mountScreen'
import { post } from '../../posts/__tests__/fixtures'
import { book, bookDetail, entry } from './fixtures'

vi.mock('@/features/books/booksApi')
vi.mock('@/features/bookshelf/bookshelfApi')
vi.mock('@/features/likes/likeApi')
vi.mock('@/features/posts/postsApi')

const review = {
  user: { id: 2, username: 'hanako', displayName: '佐藤 花子', iconUrl: null },
  rating: 5,
  review: '何度読んでも新しい発見がある。',
  updatedAt: '2026-12-01T00:00:00.000Z',
}

describe('本のページ（S-09）', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    stubBrowserForVuetify()
    vi.mocked(booksApi.fetchBook).mockResolvedValue(
      bookDetail({
        ratingAverage: 4,
        ratingCount: 12,
        statusCounts: { read: 12, reading: 3, wantToRead: 8 },
      }),
    )
    vi.mocked(booksApi.fetchReviews).mockResolvedValue({ items: [review], nextCursor: null })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  it('本の情報・星の平均・読んだ人の数・感想・出典を出す', async () => {
    const { wrapper } = await mountScreen('/books/7')

    expect(booksApi.fetchBook).toHaveBeenCalledWith(7)
    expect(booksApi.fetchReviews).toHaveBeenCalledWith(7, null)
    const text = wrapper.text()
    for (const part of [
      '星を継ぐもの',
      'J・P・ホーガン',
      '東京創元社・1980年',
      'ISBN 9784488663018',
      '★4.0（12人）',
      '読了 12人・読書中 3人・読みたい 8人',
      '何度読んでも新しい発見がある。',
      '出典：国立国会図書館書誌データ',
    ]) {
      expect(text).toContain(part)
    }
    expect(wrapper.get('a[href="/users/hanako"]').text()).toContain('佐藤 花子')
    expect(wrapper.find('[role="img"][aria-label="星5つ"]').exists()).toBe(true)
  })

  it('自分で付けた表紙があっても、本のページは色カードのまま', async () => {
    vi.mocked(booksApi.fetchBook).mockResolvedValue(
      bookDetail({ myEntry: entry({ coverUrl: 'http://127.0.0.1:9091/covers/a.webp' }) }),
    )

    const { wrapper } = await mountScreen('/books/7')

    expect(wrapper.find('img[src*="covers/"]').exists()).toBe(false)
  })

  it('評価も感想もないとき・手入力の本には出典を出さない', async () => {
    vi.mocked(booksApi.fetchBook).mockResolvedValue(bookDetail({ source: 'manual' }))
    vi.mocked(booksApi.fetchReviews).mockResolvedValue({ items: [], nextCursor: null })

    const { wrapper } = await mountScreen('/books/7')

    expect(wrapper.text()).toContain('まだ評価はありません')
    expect(wrapper.text()).toContain('まだ感想はありません')
    expect(wrapper.text()).not.toContain('出典')
  })

  it('本棚になければ「本棚に入れる」。保存すると、本と感想を読み直す', async () => {
    vi.mocked(bookshelfApi.saveEntry).mockResolvedValue(entry())
    await mountScreen('/books/7')
    expect(body().get('[data-test="shelf"]').text()).toBe('本棚に入れる')

    await click('[data-test="shelf"]')
    await body().get('input[name="status"][value="reading"]').setValue()
    await body().get('[role="dialog"] form').trigger('submit')
    await flushPromises()

    expect(bookshelfApi.saveEntry).toHaveBeenCalledWith(7, expect.anything())
    expect(booksApi.fetchBook).toHaveBeenCalledTimes(2)
    expect(booksApi.fetchReviews).toHaveBeenCalledTimes(2)
  })

  it('本棚にあれば状態を出し、押すと今の記録を開く', async () => {
    vi.mocked(booksApi.fetchBook).mockResolvedValue(
      bookDetail({ myEntry: entry({ status: 'reading', review: '途中' }) }),
    )
    await mountScreen('/books/7')

    expect(body().get('[data-test="shelf"]').text()).toBe('読書中')
    await click('[data-test="shelf"]')

    expect(body().get<HTMLTextAreaElement>('textarea[name="review"]').element.value).toBe('途中')
  })

  const offline = new ApiError(null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE)

  it('保存できたあとの読み直しに失敗しても、画面は残し、保存した状態を出す', async () => {
    vi.mocked(booksApi.fetchBook).mockResolvedValueOnce(bookDetail()).mockRejectedValue(offline)
    vi.mocked(bookshelfApi.saveEntry).mockResolvedValue(entry({ status: 'reading' }))
    const { wrapper } = await mountScreen('/books/7')

    await click('[data-test="shelf"]')
    await body().get('input[name="status"][value="reading"]').setValue()
    await body().get('[role="dialog"] form').trigger('submit')
    await flushPromises()

    expect(wrapper.text()).toContain('星を継ぐもの')
    // 古い「本棚に入れる」のままだと、空のモーダルで開き直して、記録を上書きしてしまう
    expect(body().get('[data-test="shelf"]').text()).toBe('読書中')
  })

  it('外せたあとの読み直しに失敗しても、「本棚に入れる」に戻す', async () => {
    vi.mocked(booksApi.fetchBook)
      .mockResolvedValueOnce(bookDetail({ myEntry: entry() }))
      .mockRejectedValue(offline)
    vi.mocked(bookshelfApi.removeEntry).mockResolvedValue()
    await mountScreen('/books/7')

    await click('[data-test="shelf"]')
    await click('[data-test="remove"]')
    await click('[data-test="confirm"]')

    expect(body().get('[data-test="shelf"]').text()).toBe('本棚に入れる')
  })

  it('ない本は「この本は見つかりません」', async () => {
    const notFound = new ApiError(404, 'BOOK_NOT_FOUND', 'この本は見つかりません')
    vi.mocked(booksApi.fetchBook).mockRejectedValue(notFound)
    vi.mocked(booksApi.fetchReviews).mockRejectedValue(notFound)

    const { wrapper } = await mountScreen('/books/999')

    expect(wrapper.text()).toContain('この本は見つかりません')
    expect(wrapper.find('[data-test="shelf"]').exists()).toBe(false)
  })

  it('読み込みに失敗したら、もう一度読み込める', async () => {
    vi.mocked(booksApi.fetchBook).mockRejectedValueOnce(
      new ApiError(null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE),
    )
    const { wrapper } = await mountScreen('/books/7')
    expect(wrapper.text()).toContain('読み込みに失敗しました')

    await click('[data-test="reload"]')

    expect(wrapper.text()).toContain('星を継ぐもの')
  })

  it('別の本の URL に変わったら、読み直す', async () => {
    const { router } = await mountScreen('/books/7')

    await router.push('/books/8')
    await flushPromises()

    expect(booksApi.fetchBook).toHaveBeenLastCalledWith(8)
    expect(booksApi.fetchReviews).toHaveBeenLastCalledWith(8, null)
  })

  it('数字でない本の URL は、見つからない画面', async () => {
    const { wrapper } = await mountScreen('/books/abc')

    await vi.waitFor(() => expect(wrapper.text()).toContain('ページが見つかりません'))
    expect(booksApi.fetchBook).not.toHaveBeenCalled()
  })

  describe('「投稿」のタブ', () => {
    const mine = post({ id: 1, content: 'この本の投稿', book })
    const tab = (name: string) =>
      body()
        .findAll('[role="tab"]')
        .find((item) => item.text() === name)!
    const contents = () =>
      body()
        .findAll('[data-test="content"]')
        .map((item) => item.text())
    async function emit(event: Parameters<typeof emitPostEvent>[0]) {
      emitPostEvent(event)
      await flushPromises()
    }

    beforeEach(() => {
      vi.mocked(postsApi.fetchBookPosts).mockResolvedValue({ items: [mine], nextCursor: null })
    })

    it('はじめは「感想」で、投稿は読まない。「投稿」を開くと読んで、URL に残す', async () => {
      const { router } = await mountScreen('/books/7')
      expect(tab('感想').attributes('aria-selected')).toBe('true')
      expect(postsApi.fetchBookPosts).not.toHaveBeenCalled()

      await tab('投稿').trigger('click')
      await flushPromises()

      expect(router.currentRoute.value.query).toEqual({ tab: 'posts' })
      expect(postsApi.fetchBookPosts).toHaveBeenCalledWith(7, null)
      expect(contents()).toEqual(['この本の投稿'])
      expect(body().text()).not.toContain(review.review)

      // 行き来しても、読み直さない
      await tab('感想').trigger('click')
      await flushPromises()
      expect(router.currentRoute.value.query).toEqual({})
      await tab('投稿').trigger('click')
      await flushPromises()
      expect(postsApi.fetchBookPosts).toHaveBeenCalledTimes(1)
    })

    it('?tab=posts で開くと、はじめから「投稿」。空なら「まだ投稿はありません」', async () => {
      vi.mocked(postsApi.fetchBookPosts).mockResolvedValue({ items: [], nextCursor: null })

      await mountScreen('/books/7?tab=posts')

      expect(tab('投稿').attributes('aria-selected')).toBe('true')
      expect(body().text()).toContain('まだ投稿はありません')
    })

    it('読み込みに失敗したら、もう一度読み込める', async () => {
      vi.mocked(postsApi.fetchBookPosts).mockRejectedValueOnce(offline)
      await mountScreen('/books/7?tab=posts')
      expect(body().text()).toContain('読み込みに失敗しました')

      await click('[data-test="reload-posts"]')

      expect(contents()).toEqual(['この本の投稿'])
    })

    it('本の読み込みに失敗して読み直したあとも、投稿を読む', async () => {
      vi.mocked(booksApi.fetchBook).mockRejectedValueOnce(offline)
      await mountScreen('/books/7?tab=posts')

      await click('[data-test="reload"]')

      expect(contents()).toEqual(['この本の投稿'])
    })

    it('読み始めたあとに押したハートは、届いた一覧で戻らない', async () => {
      vi.mocked(likeApi.likePost).mockResolvedValue({ liked: true, likeCount: 1 })
      vi.mocked(postsApi.fetchBookPosts).mockResolvedValueOnce({
        items: [mine],
        nextCursor: 'next',
      })
      const { wrapper } = await mountScreen('/books/7?tab=posts')
      let resolve!: (value: { items: (typeof mine)[]; nextCursor: null }) => void
      vi.mocked(postsApi.fetchBookPosts).mockReturnValue(new Promise((done) => (resolve = done)))
      wrapper.findAllComponents(InfiniteScroll).at(-1)!.vm.$emit('load')
      await click('[data-test="like"]')

      resolve({ items: [mine], nextCursor: null })
      await flushPromises()

      expect(body().get('[data-test="like"]').attributes('aria-pressed')).toBe('true')
    })

    it('消されていた投稿のハートを押すと、一覧から外れる', async () => {
      vi.mocked(likeApi.likePost).mockRejectedValue(
        new ApiError(404, 'POST_NOT_FOUND', 'この投稿は見つかりません'),
      )
      await mountScreen('/books/7?tab=posts')

      await click('[data-test="like"]')

      expect(contents()).toEqual([])
    })

    it('投稿の中の、この本の欄を押しても「投稿」のまま', async () => {
      const { router } = await mountScreen('/books/7?tab=posts')

      await body().get('article a[href^="/books/7"]').trigger('click')
      await flushPromises()

      expect(router.currentRoute.value.fullPath).toBe('/books/7?tab=posts')
    })

    it('タブと中身が結び付いている（画面読み上げ向け）', async () => {
      await mountScreen('/books/7')

      for (const name of ['感想', '投稿']) {
        await tab(name).trigger('click')
        await flushPromises()
        const panel = body().get('[role="tabpanel"]')

        expect(panel.attributes('id')).toBeTruthy()
        expect(tab(name).attributes('aria-controls')).toBe(panel.attributes('id'))
        expect(tab(name).attributes('id')).toBeTruthy()
        expect(panel.attributes('aria-labelledby')).toBe(tab(name).attributes('id'))
      }
    })

    it('別の本へ移ったら、その本の投稿を読み直す', async () => {
      const { router } = await mountScreen('/books/7?tab=posts')

      await router.push('/books/8?tab=posts')
      await flushPromises()

      expect(postsApi.fetchBookPosts).toHaveBeenLastCalledWith(8, null)
      expect(postsApi.fetchBookPosts).toHaveBeenCalledTimes(2)
    })

    it('「この本について投稿する」で、本の付いた投稿の入力を開く', async () => {
      const { pinia } = await mountScreen('/books/7')

      await click('[data-test="post-about"]')

      expect(useComposerStore(pinia).target).toEqual({
        mode: 'create',
        book: { id: 7, title: book.title, authors: book.authors },
      })
    })

    it('この本の投稿を作ると一番上へ。ほかの本の投稿は足さない', async () => {
      await mountScreen('/books/7?tab=posts')

      await emit({ type: 'created', post: post({ id: 2, content: '新しい', book }) })
      await emit({ type: 'created', post: post({ id: 3, content: '本なし' }) })

      expect(contents()).toEqual(['新しい', 'この本の投稿'])
    })

    it('直すと書き換え、本が替わった・外れた投稿は一覧から外す', async () => {
      await mountScreen('/books/7?tab=posts')

      await emit({ type: 'updated', post: { ...mine, content: '直した' } })
      expect(contents()).toEqual(['直した'])

      await emit({ type: 'updated', post: { ...mine, book: { ...book, id: 8 } } })
      expect(contents()).toEqual([])
      expect(body().text()).toContain('まだ投稿はありません')
    })

    it('消した投稿は一覧から外す', async () => {
      await mountScreen('/books/7?tab=posts')

      await emit({ type: 'deleted', id: 1 })

      expect(contents()).toEqual([])
    })

    it('読み込みの途中で投稿を作ったら、読み直す（古い返事で消えないように）', async () => {
      vi.mocked(postsApi.fetchBookPosts).mockReturnValueOnce(new Promise(() => {}))
      await mountScreen('/books/7?tab=posts')

      await emit({ type: 'created', post: post({ id: 2, book }) })

      expect(postsApi.fetchBookPosts).toHaveBeenCalledTimes(2)
    })
  })
})
