import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import * as booksApi from '@/features/books/booksApi'
import * as bookshelfApi from '@/features/bookshelf/bookshelfApi'
import * as followApi from '@/features/follows/followApi'
import * as usersApi from '@/features/users/usersApi'
import { ApiError, NETWORK_ERROR_MESSAGE } from '@/shared/api/errors'
import { usePageTitleStore } from '@/shared/layout/pageTitleStore'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { body, click, mountScreen } from '../../../shared/__tests__/mountScreen'
import { book, entry } from '../../books/__tests__/fixtures'

vi.mock('@/features/books/booksApi')
vi.mock('@/features/bookshelf/bookshelfApi')
vi.mock('@/features/follows/followApi')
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
  ...values,
})
const shelf = (items: bookshelfApi.BookshelfEntry[], nextCursor: string | null = null) => ({
  items,
  nextCursor,
})
const mine = entry({ status: 'read', rating: 4, review: '後半の展開に驚いた。', isPublic: false })

describe('プロフィール（S-05 の「本棚」）', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    stubBrowserForVuetify()
    vi.mocked(usersApi.fetchProfile).mockResolvedValue(profile())
    vi.mocked(bookshelfApi.fetchShelf).mockResolvedValue(shelf([mine]))
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    Reflect.deleteProperty(HTMLElement.prototype, 'scrollHeight')
    Reflect.deleteProperty(HTMLElement.prototype, 'clientHeight')
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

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
    const { wrapper, pinia } = await mountScreen('/users/taro')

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

    const { wrapper } = await mountScreen('/users/taro')

    const [withCover, without] = wrapper.findAll('[data-test="entry"]')
    expect(withCover!.get('img').attributes('src')).toBe('http://127.0.0.1:9091/covers/a.webp')
    expect(without!.find('img').exists()).toBe(false)
  })

  it('自己紹介があれば出す', async () => {
    vi.mocked(usersApi.fetchProfile).mockResolvedValue(profile({ bio: 'SF が好きです' }))

    const { wrapper } = await mountScreen('/users/taro')

    expect(wrapper.text()).toContain('SF が好きです')
  })

  it('絞り込みは URL の status。知らない値は「すべて」', async () => {
    const { wrapper, router } = await mountScreen('/users/taro?status=finished')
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
    const { router } = await mountScreen('/users/taro')

    await click('[data-test="read-count"]')

    expect(router.currentRoute.value.query.status).toBe('read')
  })

  it('3行に収まらない感想は、押すと全部出る', async () => {
    stubTextHeight(120, 60)
    await mountScreen('/users/taro')
    const review = () => body().get('[data-test="review"]')
    expect(review().classes()).toContain('clamped')
    expect(review().attributes()).toMatchObject({ role: 'button', 'aria-expanded': 'false' })

    await click('[data-test="review"]')

    expect(review().classes()).not.toContain('clamped')
    expect(review().attributes('aria-expanded')).toBe('true')
  })

  it('3行に収まる短い感想は、押せる形にしない', async () => {
    stubTextHeight(40, 40)

    await mountScreen('/users/taro')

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

    const { wrapper } = await saveFirstEntry('/users/taro')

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

    const { wrapper } = await saveFirstEntry('/users/taro?status=read')

    expect(wrapper.find('[data-test="entry"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('読了の本はまだありません')
  })

  it('本棚から外した本は、一覧から抜く。続きがある間は、空の文言を出さない', async () => {
    vi.mocked(bookshelfApi.fetchShelf).mockResolvedValue(shelf([mine], 'next'))
    vi.mocked(bookshelfApi.removeEntry).mockResolvedValue()
    const { wrapper } = await mountScreen('/users/taro')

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

    const { wrapper } = await saveFirstEntry('/users/taro')

    expect(wrapper.text()).toContain('2026年12月から利用しています')
    expect(wrapper.text()).not.toContain('読み込みに失敗しました')
  })

  it.each([
    ['want_to_read', '読みたい本はまだありません'],
    ['reading', '読書中の本はまだありません'],
    ['read', '読了の本はまだありません'],
  ])('絞り込み（%s）で0件なら「%s」', async (status, message) => {
    vi.mocked(bookshelfApi.fetchShelf).mockResolvedValue(shelf([]))

    const { wrapper } = await mountScreen(`/users/taro?status=${status}`)

    expect(wrapper.text()).toContain(message)
    expect(wrapper.text()).not.toContain('まだ本棚に本がありません')
    expect(wrapper.text()).not.toContain('本を探す')
  })

  it('他の人の本を押すと、本のページへ', async () => {
    vi.mocked(usersApi.fetchProfile).mockResolvedValue(profile({ username: 'hanako', isMe: false }))
    const { router } = await mountScreen('/users/hanako')

    await click('[data-test="open-entry"]')

    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe(`/books/${book.id}`))
  })

  it('自分の本棚が空なら、「本を探す」を出す', async () => {
    vi.mocked(bookshelfApi.fetchShelf).mockResolvedValue(shelf([]))

    const { wrapper } = await mountScreen('/users/taro')

    expect(wrapper.text()).toContain('まだ本棚に本がありません。検索から本を探してみましょう')
    expect(wrapper.get('a[href="/search?tab=books"]').text()).toBe('本を探す')
  })

  it('他の人の本棚が空なら、文言だけ', async () => {
    vi.mocked(usersApi.fetchProfile).mockResolvedValue(profile({ username: 'hanako', isMe: false }))
    vi.mocked(bookshelfApi.fetchShelf).mockResolvedValue(shelf([]))

    const { wrapper } = await mountScreen('/users/hanako')

    expect(wrapper.text()).toContain('まだ本棚に本がありません')
    expect(wrapper.text()).not.toContain('本を探す')
  })

  it('いない人は「このアカウントは存在しません」', async () => {
    const notFound = new ApiError(404, 'USER_NOT_FOUND', 'このアカウントは存在しません')
    vi.mocked(usersApi.fetchProfile).mockRejectedValue(notFound)
    vi.mocked(bookshelfApi.fetchShelf).mockRejectedValue(notFound)

    const { wrapper } = await mountScreen('/users/nobody')

    expect(wrapper.text()).toContain('このアカウントは存在しません')
    expect(wrapper.find('[data-test="filter-all"]').exists()).toBe(false)
  })

  it('読み込みに失敗したら、もう一度読み込める', async () => {
    vi.mocked(usersApi.fetchProfile).mockRejectedValueOnce(
      new ApiError(null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE),
    )
    const { wrapper } = await mountScreen('/users/taro')
    expect(wrapper.text()).toContain('読み込みに失敗しました')

    await click('[data-test="reload"]')

    expect(wrapper.text()).toContain('2026年12月から利用しています')
  })

  it('別の人の URL に変わったら、読み直す', async () => {
    const { router } = await mountScreen('/users/taro')

    await router.push('/users/hanako')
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
})
