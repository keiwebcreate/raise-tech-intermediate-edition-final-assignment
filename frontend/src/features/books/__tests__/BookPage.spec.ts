import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import * as booksApi from '@/features/books/booksApi'
import * as bookshelfApi from '@/features/bookshelf/bookshelfApi'
import { ApiError, NETWORK_ERROR_MESSAGE } from '@/shared/api/errors'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { body, click, mountScreen } from '../../../shared/__tests__/mountScreen'
import { bookDetail, entry } from './fixtures'

vi.mock('@/features/books/booksApi')
vi.mock('@/features/bookshelf/bookshelfApi')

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
})
