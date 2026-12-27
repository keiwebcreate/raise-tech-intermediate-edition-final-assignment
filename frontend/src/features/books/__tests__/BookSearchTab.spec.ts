import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import * as booksApi from '@/features/books/booksApi'
import * as bookshelfApi from '@/features/bookshelf/bookshelfApi'
import { ApiError, NETWORK_ERROR_MESSAGE } from '@/shared/api/errors'
import { useSnackbarStore } from '@/shared/snackbarStore'
import type { CursorPage } from '@/shared/useCursorList'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { body, click, mountScreen } from '../../../shared/__tests__/mountScreen'
import { book, bookDetail, candidate, entry } from './fixtures'

vi.mock('@/features/books/booksApi')
vi.mock('@/features/bookshelf/bookshelfApi')

const UNAVAILABLE = '今は本を探せません。時間をおいて再度お試しください'
type Page = CursorPage<booksApi.BookCandidate>
const found = (items: booksApi.BookCandidate[], nextCursor: string | null = null): Page => ({
  items,
  nextCursor,
})

const searchBox = () => body().get<HTMLInputElement>('input[name="q"]')
const searchButton = () => body().get('[data-test="search"]')
async function search(words: string) {
  await searchBox().setValue(words)
  await body().get('form[role="search"]').trigger('submit')
  await flushPromises()
}

describe('BookSearchTab（検索の画面の「本」タブ）', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    stubBrowserForVuetify()
    vi.mocked(booksApi.searchBooks).mockResolvedValue(found([candidate()]))
    vi.mocked(booksApi.fetchBook).mockResolvedValue(bookDetail())
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  it('「題名か ISBN で探す」の欄があり、空のあいだは押せない。開いただけでは探さない', async () => {
    const { wrapper } = await mountScreen('/search?tab=books')

    expect(wrapper.find('h2').exists()).toBe(false) // 見出しは、タブになった
    expect(wrapper.text()).toContain('題名か ISBN で探す')
    expect(searchButton().attributes('disabled')).toBeDefined()
    expect(booksApi.searchBooks).not.toHaveBeenCalled()

    await searchBox().setValue('　 ')
    expect(searchButton().attributes('disabled')).toBeDefined()
  })

  it('言葉を入れて探すと、URL に入れて、結果と出典を出す', async () => {
    const { wrapper, router } = await mountScreen('/search')

    await search(' 愚かな薔薇 ')

    expect(router.currentRoute.value.query).toEqual({ tab: 'books', q: '愚かな薔薇' })
    expect(booksApi.searchBooks).toHaveBeenCalledTimes(1)
    expect(booksApi.searchBooks).toHaveBeenCalledWith('愚かな薔薇', null)
    const row = wrapper.get('[data-test="result"]').text()
    for (const text of ['愚かな薔薇 上', '恩田 陸', '徳間書店', '2024年'])
      expect(row).toContain(text)
    expect(wrapper.text()).toContain('出典：国立国会図書館書誌データ')
  })

  it('URL の言葉で開くと、そのまま探す', async () => {
    await mountScreen('/search?tab=books&q=%E8%96%94%E8%96%87')

    expect(searchBox().element.value).toBe('薔薇')
    expect(booksApi.searchBooks).toHaveBeenCalledWith('薔薇', null)
  })

  it('変換中の Enter では送らない', async () => {
    await mountScreen('/search')
    const event = new KeyboardEvent('keydown', {
      key: 'Enter',
      isComposing: true,
      bubbles: true,
      cancelable: true,
    })

    searchBox().element.dispatchEvent(event)

    expect(event.defaultPrevented).toBe(true)
  })

  it('待つあいだは「探しています…」を出し、もう一度は送らない', async () => {
    let finish: (page: Page) => void = () => {}
    vi.mocked(booksApi.searchBooks).mockReturnValue(new Promise((resolve) => (finish = resolve)))
    const { wrapper } = await mountScreen('/search')

    await search('薔薇')
    await search('薔薇')

    expect(wrapper.text()).toContain('探しています…')
    expect(searchButton().attributes('disabled')).toBeDefined()
    expect(booksApi.searchBooks).toHaveBeenCalledTimes(1)

    finish(found([candidate()]))
    await flushPromises()
    expect(wrapper.text()).not.toContain('探しています…')
    expect(searchButton().attributes('disabled')).toBeUndefined()
  })

  it('見つからないときは、その言葉を入れた文言', async () => {
    vi.mocked(booksApi.searchBooks).mockResolvedValue(found([]))
    const { wrapper } = await mountScreen('/search')

    await search('ないほん')

    expect(wrapper.text()).toContain('「ないほん」に一致する本は見つかりませんでした')
    expect(wrapper.text()).toContain('見つからないときは手で入れる')
  })

  it('探せないときは文言と手入力を出し、同じ言葉でもう一度探せる', async () => {
    vi.mocked(booksApi.searchBooks).mockRejectedValueOnce(
      new ApiError(503, 'BOOK_SEARCH_UNAVAILABLE', UNAVAILABLE),
    )
    const { wrapper } = await mountScreen('/search')

    await search('薔薇')

    expect(wrapper.get('[role="alert"]').text()).toContain(UNAVAILABLE)
    expect(wrapper.text()).toContain('見つからないときは手で入れる')

    await search('薔薇')

    expect(booksApi.searchBooks).toHaveBeenCalledTimes(2)
    expect(wrapper.find('[data-test="result"]').exists()).toBe(true)
  })

  it('言葉が長すぎるときは、項目の文言を出す', async () => {
    const message = '検索する言葉は100文字以内で入力してください'
    vi.mocked(booksApi.searchBooks).mockRejectedValue(
      new ApiError(422, 'VALIDATION_ERROR', '確認してください', { q: message }),
    )
    const { wrapper } = await mountScreen('/search')

    await search('あ'.repeat(101))

    expect(wrapper.get('[role="alert"]').text()).toContain(message)
  })

  it('「さらに表示」で続きを足す', async () => {
    vi.mocked(booksApi.searchBooks)
      .mockResolvedValueOnce(found([candidate()], 'next'))
      .mockResolvedValueOnce(found([candidate({ ndlId: '2', title: '愚かな薔薇 下' })]))
    const { wrapper } = await mountScreen('/search')
    await search('薔薇')

    await click('[data-test="more"]')

    expect(booksApi.searchBooks).toHaveBeenLastCalledWith('薔薇', 'next')
    expect(wrapper.findAll('[data-test="result"]')).toHaveLength(2)
    expect(wrapper.find('[data-test="more"]').exists()).toBe(false)
  })

  it('まだ取り込んでいない本を開くと、取り込んでから本のページへ', async () => {
    vi.mocked(booksApi.importBook).mockResolvedValue(book)
    const { router } = await mountScreen('/search?q=%E8%96%94')

    await click('[data-test="open-book"]')

    expect(booksApi.importBook).toHaveBeenCalledWith('000001')
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/books/7'))
  })

  it('取り込み済みの本は、取り込まずに本のページへ', async () => {
    vi.mocked(booksApi.searchBooks).mockResolvedValue(found([candidate({ bookId: 3 })]))
    const { router } = await mountScreen('/search?q=%E8%96%94')

    await click('[data-test="open-book"]')

    expect(booksApi.importBook).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/books/3'))
  })

  it('取り込みの期限が切れていたら、知らせる', async () => {
    const message = '本の情報の期限が切れました。もう一度検索してください'
    vi.mocked(booksApi.importBook).mockRejectedValue(
      new ApiError(409, 'BOOK_CANDIDATE_EXPIRED', message),
    )
    const { router, pinia } = await mountScreen('/search?q=%E8%96%94')

    await click('[data-test="add"]')

    expect(useSnackbarStore(pinia).message).toBe(message)
    expect(router.currentRoute.value.path).toBe('/search')
    expect(body().find('[role="dialog"]').exists()).toBe(false)
  })

  it('「本棚に入れる」は、今の記録を読んでから開く（前の感想を消さない）', async () => {
    vi.mocked(booksApi.importBook).mockResolvedValue(book)
    vi.mocked(booksApi.fetchBook).mockResolvedValue(
      bookDetail({ myEntry: entry({ review: '前の感想' }) }),
    )
    await mountScreen('/search?q=%E8%96%94')

    await click('[data-test="add"]')

    expect(booksApi.fetchBook).toHaveBeenCalledWith(7)
    expect(body().get<HTMLTextAreaElement>('textarea[name="review"]').element.value).toBe(
      '前の感想',
    )
  })

  it('保存すると、探し直さずに、その行に状態を出す', async () => {
    vi.mocked(booksApi.searchBooks).mockResolvedValue(found([candidate({ bookId: 7 })]))
    vi.mocked(bookshelfApi.saveEntry).mockResolvedValue(entry({ status: 'reading' }))
    const { wrapper } = await mountScreen('/search?q=%E8%96%94')
    expect(wrapper.find('[data-test="my-status"]').exists()).toBe(false)

    await click('[data-test="add"]')
    await body().get('input[name="status"][value="reading"]').setValue()
    await body().get('[role="dialog"] form').trigger('submit')
    await flushPromises()

    expect(wrapper.get('[data-test="my-status"]').text()).toBe('読書中')
    expect(booksApi.searchBooks).toHaveBeenCalledTimes(1)
  })

  describe('手で入れる（BK-08）', () => {
    const fillManual = async (values: Record<string, string>) => {
      for (const [name, value] of Object.entries(values)) {
        await body().get(`input[name="${name}"]`).setValue(value)
      }
      await body().get('form[data-test="manual"]').trigger('submit')
      await flushPromises()
    }

    it('入れた本で、本棚の記録のモーダルを開く', async () => {
      vi.mocked(booksApi.createBook).mockResolvedValue(book)
      await mountScreen('/search')
      expect(body().find('form[data-test="manual"]').exists()).toBe(false)

      await click('[data-test="open-manual"]')
      await fillManual({ title: '手で入れた本', publishedYear: '２０２４' })

      expect(booksApi.createBook).toHaveBeenCalledWith({
        title: '手で入れた本',
        authors: '',
        publisher: '',
        publishedYear: '2024', // 全角の数字はそろえる
        isbn: '',
      })
      expect(booksApi.fetchBook).toHaveBeenCalledWith(7)
      expect(body().get('[role="dialog"]').text()).toContain(book.title)
    })

    it('入れたあとの読み込みに失敗したら、できた本のページへ（入れ直して2冊にしない）', async () => {
      vi.mocked(booksApi.createBook).mockResolvedValue(book)
      vi.mocked(booksApi.fetchBook).mockRejectedValue(
        new ApiError(500, 'INTERNAL_ERROR', NETWORK_ERROR_MESSAGE),
      )
      const { router } = await mountScreen('/search')
      await click('[data-test="open-manual"]')

      await fillManual({ title: '本' })

      await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/books/7'))
    })

    it('項目の誤りは欄の下に出す', async () => {
      vi.mocked(booksApi.createBook).mockRejectedValue(
        new ApiError(422, 'VALIDATION_ERROR', '確認してください', {
          title: '題名を入力してください',
          isbn: 'ISBN を正しく入力してください',
        }),
      )
      const { wrapper } = await mountScreen('/search')
      await click('[data-test="open-manual"]')

      await fillManual({ isbn: '123' })

      expect(wrapper.text()).toContain('題名を入力してください')
      expect(wrapper.text()).toContain('ISBN を正しく入力してください')
      expect(body().get<HTMLInputElement>('input[name="isbn"]').element.value).toBe('123')
    })

    it('サーバーの中の失敗は「保存に失敗しました…」', async () => {
      vi.mocked(booksApi.createBook).mockRejectedValue(
        new ApiError(500, 'INTERNAL_ERROR', NETWORK_ERROR_MESSAGE),
      )
      const { wrapper } = await mountScreen('/search')
      await click('[data-test="open-manual"]')

      await fillManual({ title: '本' })

      expect(wrapper.text()).toContain('保存に失敗しました。時間をおいて再度お試しください')
    })
  })
})
