import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import BookPickerDialog from '@/features/books/BookPickerDialog.vue'
import * as booksApi from '@/features/books/booksApi'
import { ApiError, NETWORK_ERROR_MESSAGE } from '@/shared/api/errors'
import { SAVE_FAILED_MESSAGE } from '@/shared/messages'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { body, click } from '../../../shared/__tests__/mountScreen'
import { mountPart } from '../../posts/__tests__/mountPosts'
import { book, candidate } from './fixtures'

vi.mock('@/features/books/booksApi')

const EXPIRED = '本の情報の期限が切れました。もう一度検索してください'

describe('本を選ぶ（M-07）', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    stubBrowserForVuetify()
    vi.mocked(booksApi.searchBooks).mockResolvedValue({ items: [candidate()], nextCursor: null })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  const searchBox = () => body().get<HTMLInputElement>('input[name="q"]')
  async function search(words = '薔薇') {
    await searchBox().setValue(words)
    await body().get('form[role="search"]').trigger('submit')
    await flushPromises()
  }

  async function setup() {
    const mounted = await mountPart(BookPickerDialog, { modelValue: true })
    const picked = () => mounted.wrapper.emitted('pick')?.map(([value]) => value)
    const closed = () => mounted.wrapper.emitted('update:modelValue')?.at(-1)?.[0] === false
    const setOpen = async (modelValue: boolean) => {
      await mounted.wrapper.setProps({ modelValue })
      await flushPromises()
    }
    return { ...mounted, picked, closed, setOpen }
  }

  it('題名と検索欄を出し、結果には「選ぶ」を出す。「本棚に入れる」は出さない', async () => {
    await setup()
    expect(body().get('[role="dialog"]').text()).toContain('本を選ぶ')

    await search(' 愚かな薔薇 ')

    expect(booksApi.searchBooks).toHaveBeenCalledWith('愚かな薔薇', null)
    const row = body().get('[data-test="result"]')
    expect(row.text()).toContain('愚かな薔薇 上')
    expect(row.get('[data-test="pick-book"]').text()).toBe('選ぶ')
    expect(body().text()).not.toContain('本棚に入れる')
    expect(body().text()).toContain('出典：国立国会図書館書誌データ')
  })

  it('同じ言葉でもう一度探せる', async () => {
    await setup()

    await search()
    await search()

    expect(booksApi.searchBooks).toHaveBeenCalledTimes(2)
  })

  it('まだ取り込んでいない本は、取り込んでから返して閉じる', async () => {
    vi.mocked(booksApi.importBook).mockResolvedValue(book)
    const { picked, closed } = await setup()
    await search()

    await click('[data-test="pick-book"]')

    expect(booksApi.importBook).toHaveBeenCalledWith('000001')
    expect(picked()).toEqual([book])
    expect(closed()).toBe(true)
  })

  it('取り込み済みの本は、取り込まずに返す', async () => {
    vi.mocked(booksApi.searchBooks).mockResolvedValue({
      items: [candidate({ bookId: 3 })],
      nextCursor: null,
    })
    const { picked, closed } = await setup()
    await search()

    await click('[data-test="pick-book"]')

    expect(booksApi.importBook).not.toHaveBeenCalled()
    expect(picked()).toEqual([{ id: 3, title: '愚かな薔薇 上', authors: '恩田 陸' }])
    expect(closed()).toBe(true)
  })

  it.each([
    ['期限切れ', new ApiError(409, 'BOOK_CANDIDATE_EXPIRED', EXPIRED), EXPIRED],
    [
      'サーバーの失敗',
      new ApiError(500, 'INTERNAL_ERROR', NETWORK_ERROR_MESSAGE),
      SAVE_FAILED_MESSAGE,
    ],
  ])('取り込みの%sは知らせて、開いたままにする', async (_name, error, message) => {
    vi.mocked(booksApi.importBook).mockRejectedValue(error)
    const { pinia, picked, closed } = await setup()
    await search()

    await click('[data-test="pick-book"]')

    expect(useSnackbarStore(pinia).message).toBe(message)
    expect(picked()).toBeUndefined()
    expect(closed()).toBe(false)
  })

  it('2回押しても1回だけ取り込む', async () => {
    vi.mocked(booksApi.importBook).mockReturnValue(new Promise(() => {}))
    await setup()
    await search()

    await click('[data-test="pick-book"]')
    await click('[data-test="pick-book"]')

    expect(booksApi.importBook).toHaveBeenCalledTimes(1)
  })

  it('取り込みの途中で閉じたら、あとで届いた本は使わない', async () => {
    let finish: () => void = () => {}
    vi.mocked(booksApi.importBook).mockReturnValue(
      new Promise((resolve) => (finish = () => resolve(book))),
    )
    const { picked, setOpen } = await setup()
    await search()
    await click('[data-test="pick-book"]')

    await click('[data-test="close-picker"]')
    await setOpen(false)
    await setOpen(true)
    finish()
    await flushPromises()

    expect(picked()).toBeUndefined()
  })

  it('取り込みの途中で閉じたら、あとで届いた失敗も出さない', async () => {
    let fail: () => void = () => {}
    vi.mocked(booksApi.importBook).mockReturnValue(
      new Promise((_resolve, reject) => {
        fail = () => reject(new ApiError(409, 'BOOK_CANDIDATE_EXPIRED', EXPIRED))
      }),
    )
    const { pinia, setOpen } = await setup()
    await search()
    await click('[data-test="pick-book"]')

    await setOpen(false)
    fail()
    await flushPromises()

    expect(useSnackbarStore(pinia).message).not.toBe(EXPIRED)
  })

  it('開き直すと、前の言葉と結果は残らず、また選べる', async () => {
    vi.mocked(booksApi.importBook)
      .mockReturnValueOnce(new Promise(() => {}))
      .mockResolvedValueOnce(book)
    const { picked, setOpen } = await setup()
    await search()
    await click('[data-test="pick-book"]')

    await setOpen(false)
    await setOpen(true)

    expect(searchBox().element.value).toBe('')
    expect(body().find('[data-test="result"]').exists()).toBe(false)
    await search()
    await click('[data-test="pick-book"]')
    expect(picked()).toEqual([book])
  })

  it('閉じたら、開く前に操作していた所（「本を付ける」）へ戻る', async () => {
    const opener = document.body.appendChild(document.createElement('button'))
    const { wrapper } = await mountPart(BookPickerDialog, { modelValue: false })
    opener.focus()
    await wrapper.setProps({ modelValue: true })
    await flushPromises()
    searchBox().element.focus()

    await wrapper.setProps({ modelValue: false })
    await flushPromises()

    expect(document.activeElement).toBe(opener)
  })

  it('手で入れた本は、そのまま返して閉じる（本棚の記録は開かない）', async () => {
    vi.mocked(booksApi.createBook).mockResolvedValue(book)
    const { picked, closed } = await setup()

    await click('[data-test="open-manual"]')
    await body().get('input[name="title"]').setValue('手で入れた本')
    await body().get('form[data-test="manual"]').trigger('submit')
    await flushPromises()

    expect(picked()).toEqual([book])
    expect(closed()).toBe(true)
    expect(booksApi.fetchBook).not.toHaveBeenCalled()
  })
})
