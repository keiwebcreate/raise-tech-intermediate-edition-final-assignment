import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import * as booksApi from '@/features/books/booksApi'
import * as hashtagsApi from '@/features/hashtags/hashtagsApi'
import * as usersApi from '@/features/users/usersApi'
import { book, bookDetail, candidate } from '../../books/__tests__/fixtures'
import { user } from '../../follows/__tests__/fixtures'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { body, click, mountScreen } from '../../../shared/__tests__/mountScreen'

vi.mock('@/features/books/booksApi')
vi.mock('@/features/hashtags/hashtagsApi')
vi.mock('@/features/users/usersApi')

const selected = () => body().get('[role="tab"][aria-selected="true"]').text()
const box = () => body().get<HTMLInputElement>('input[name="q"]')
async function search(words: string) {
  await box().setValue(words)
  await body().get('form[role="search"]').trigger('submit')
  await flushPromises()
}

describe('検索の画面（S-08 のタブ）', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    stubBrowserForVuetify()
    vi.mocked(booksApi.searchBooks).mockResolvedValue({ items: [candidate()], nextCursor: null })
    vi.mocked(usersApi.searchUsers).mockResolvedValue({ items: [user()], nextCursor: null })
    vi.mocked(hashtagsApi.searchHashtags).mockResolvedValue({ items: [{ name: '読書会' }] })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  it('タブは「ユーザー」「本」「ハッシュタグ」の順', async () => {
    const { wrapper } = await mountScreen('/search')

    expect(wrapper.findAll('[role="tab"]').map((tab) => tab.text())).toEqual([
      'ユーザー',
      '本',
      'ハッシュタグ',
    ])
  })

  it('本の返事を待つ間に2往復しても検索は1回で、届いた結果を出す', async () => {
    let answer!: (value: Awaited<ReturnType<typeof booksApi.searchBooks>>) => void
    vi.mocked(booksApi.searchBooks).mockReturnValue(new Promise((resolve) => (answer = resolve)))
    const { wrapper, router } = await mountScreen('/search?tab=books&q=薔薇')
    for (const tab of ['users', 'books', 'hashtags', 'books']) {
      await click(`#search-tab-${tab}`)
      await vi.waitFor(() => expect(router.currentRoute.value.query.tab).toBe(tab))
      await flushPromises()
    }
    expect(booksApi.searchBooks).toHaveBeenCalledTimes(1)
    answer({ items: [candidate({ title: '待っていた本' })], nextCursor: null })
    await flushPromises()
    expect(wrapper.text()).toContain('待っていた本')
    expect(usersApi.searchUsers).not.toHaveBeenCalled()
    expect(hashtagsApi.searchHashtags).not.toHaveBeenCalled()
  })

  it('戻ったあと URL の言葉が変われば探し直して新しい結果を出す', async () => {
    const { wrapper, router } = await mountScreen('/search?tab=books&q=薔薇')
    await flushPromises()
    await click('#search-tab-users')
    await vi.waitFor(() => expect(router.currentRoute.value.query.tab).toBe('users'))
    await click('#search-tab-books')
    await vi.waitFor(() => expect(router.currentRoute.value.query.tab).toBe('books'))
    await flushPromises()
    vi.mocked(booksApi.searchBooks)
      .mockClear()
      .mockResolvedValue({ items: [candidate({ title: '別の本' })], nextCursor: null })
    await router.replace('/search?tab=books&q=別の言葉')
    await flushPromises()
    expect(booksApi.searchBooks).toHaveBeenCalledExactlyOnceWith('別の言葉', null)
    expect(wrapper.text()).toContain('別の本')
  })

  it('本棚の返事を待つ間にタブを替えたら開かず、戻って押し直したら開く', async () => {
    let answer!: (value: Awaited<ReturnType<typeof booksApi.fetchBook>>) => void
    vi.mocked(booksApi.searchBooks).mockResolvedValue({
      items: [candidate({ bookId: book.id, title: book.title })],
      nextCursor: null,
    })
    vi.mocked(booksApi.fetchBook)
      .mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
      .mockResolvedValue(bookDetail())
    const { router } = await mountScreen('/search?tab=books&q=星')

    await click('[data-test="add"]')
    expect(booksApi.fetchBook).toHaveBeenCalledExactlyOnceWith(book.id)
    expect(body().find('[role="dialog"]').exists()).toBe(false)
    await click('#search-tab-users')
    await vi.waitFor(() => expect(router.currentRoute.value.query.tab).toBe('users'))
    answer(bookDetail())
    await flushPromises()

    expect(selected()).toBe('ユーザー')
    expect(body().find('[role="dialog"]').exists()).toBe(false)

    await click('#search-tab-books')
    await vi.waitFor(() => expect(router.currentRoute.value.query.tab).toBe('books'))
    await flushPromises()
    expect(body().find('[role="dialog"]').exists()).toBe(false)
    await click('[data-test="add"]')

    expect(booksApi.fetchBook).toHaveBeenCalledTimes(2)
    expect(body().get('[role="dialog"]').text()).toContain(book.title)
    expect(body().get('[role="dialog"] button[type="submit"]').text()).toBe('保存する')
  })

  it('本棚のモーダルを開いたままタブが替わったら閉じ、戻っても勝手に開かない', async () => {
    vi.mocked(booksApi.searchBooks).mockResolvedValue({
      items: [candidate({ bookId: book.id, title: book.title })],
      nextCursor: null,
    })
    vi.mocked(booksApi.fetchBook).mockResolvedValue(bookDetail())
    const { router } = await mountScreen('/search?tab=books&q=星')
    await click('[data-test="add"]')
    expect(body().get('[role="dialog"]').text()).toContain(book.title)

    // モーダルの上からはタブを押せないので、履歴などによって URL が変わる場合を確かめる。
    await router.replace('/search?tab=users')
    await flushPromises()
    expect(selected()).toBe('ユーザー')
    expect(body().find('[role="dialog"]').exists()).toBe(false)

    await click('#search-tab-books')
    await vi.waitFor(() => expect(router.currentRoute.value.query.tab).toBe('books'))
    await flushPromises()
    expect(selected()).toBe('本')
    expect(body().find('[role="dialog"]').exists()).toBe(false)
    expect(booksApi.fetchBook).toHaveBeenCalledExactlyOnceWith(book.id)
  })

  it.each([
    ['/search', '本'],
    ['/search?tab=nothing', '本'],
    ['/search?tab=books', '本'],
    ['/search?tab=users', 'ユーザー'],
    ['/search?tab=hashtags', 'ハッシュタグ'],
  ])('%s では「%s」のタブを開く', async (path, label) => {
    await mountScreen(path)

    expect(selected()).toBe(label)
  })

  it('タブを押すと URL が変わる（履歴は増やさない）', async () => {
    const { router } = await mountScreen('/search?tab=books')
    const replace = vi.spyOn(router, 'replace')

    await click('#search-tab-users')

    await vi.waitFor(() => expect(router.currentRoute.value.query).toEqual({ tab: 'users' }))
    expect(replace).toHaveBeenCalledTimes(1)
    expect(selected()).toBe('ユーザー')
  })

  it('ユーザーで入れた言葉で本を探さず、タブを戻すと前の言葉と結果が出る', async () => {
    const { wrapper, router } = await mountScreen('/search?tab=users')
    await search('hana')
    expect(router.currentRoute.value.query).toEqual({ tab: 'users', q: 'hana' })

    await click('#search-tab-books')
    await vi.waitFor(() => expect(router.currentRoute.value.query).toEqual({ tab: 'books' }))
    await flushPromises()
    expect(box().element.value).toBe('')
    expect(booksApi.searchBooks).not.toHaveBeenCalled()

    await click('#search-tab-users')
    await vi.waitFor(() =>
      expect(router.currentRoute.value.query).toEqual({ tab: 'users', q: 'hana' }),
    )
    await flushPromises()
    expect(box().element.value).toBe('hana')
    expect(wrapper.text()).toContain('@hanako')
  })

  it('ユーザーと本の言葉で、ハッシュタグを探さない', async () => {
    const { router } = await mountScreen('/search?tab=users&q=hana')
    await click('#search-tab-books')
    await vi.waitFor(() => expect(router.currentRoute.value.query).toEqual({ tab: 'books' }))
    await search('薔薇')

    await click('#search-tab-hashtags')
    await vi.waitFor(() => expect(router.currentRoute.value.query).toEqual({ tab: 'hashtags' }))
    await flushPromises()

    expect(box().element.value).toBe('')
    expect(hashtagsApi.searchHashtags).not.toHaveBeenCalled()
  })

  it('本の言葉は、本のタブに覚える', async () => {
    const { router } = await mountScreen('/search')
    await search('薔薇')

    await click('#search-tab-users')
    await vi.waitFor(() => expect(router.currentRoute.value.query).toEqual({ tab: 'users' }))
    expect(usersApi.searchUsers).not.toHaveBeenCalled()

    await click('#search-tab-books')
    await vi.waitFor(() =>
      expect(router.currentRoute.value.query).toEqual({ tab: 'books', q: '薔薇' }),
    )
  })

  it('画面を離れて開き直すと、覚えた言葉はない', async () => {
    const { router } = await mountScreen('/search?tab=users&q=hana')
    await router.push('/no-such-page')
    await flushPromises()
    await router.push('/search?tab=books')
    await flushPromises()

    await click('#search-tab-users')

    await vi.waitFor(() => expect(router.currentRoute.value.query).toEqual({ tab: 'users' }))
  })
})
