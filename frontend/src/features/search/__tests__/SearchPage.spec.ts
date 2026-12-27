import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import * as booksApi from '@/features/books/booksApi'
import * as hashtagsApi from '@/features/hashtags/hashtagsApi'
import * as usersApi from '@/features/users/usersApi'
import { candidate } from '../../books/__tests__/fixtures'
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
