import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import * as followApi from '@/features/follows/followApi'
import { ApiError, NETWORK_ERROR_MESSAGE } from '@/shared/api/errors'
import type { CursorPage } from '@/shared/useCursorList'
import { user } from '../../follows/__tests__/fixtures'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { body, click, mountScreen, nextMillisecond } from '../../../shared/__tests__/mountScreen'
import * as usersApi from '../usersApi'

vi.mock('../usersApi')
vi.mock('@/features/follows/followApi')

const searchUsers = vi.mocked(usersApi.searchUsers)

type Page = CursorPage<usersApi.UserListItem>
const found = (items: usersApi.UserListItem[], nextCursor: string | null = null): Page => ({
  items,
  nextCursor,
})

const PROMPT = 'ユーザー名や名前で検索できます'
const TOO_LONG = '検索する言葉は50文字以内で入力してください'
const FAILED = '検索に失敗しました'

const box = () => body().get<HTMLInputElement>('input[name="q"]')
async function search(words: string) {
  await box().setValue(words)
  await body().get('form[role="search"]').trigger('submit')
  await flushPromises()
}

// 画面の下に来たことを知らせる（jsdom には IntersectionObserver がない）
let reachBottom: () => void = () => {}
function stubIntersection() {
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
        reachBottom = () => callback([{ isIntersecting: true }])
      }
      observe() {}
      disconnect() {}
    },
  )
}

describe('UserSearchTab（検索の画面の「ユーザー」タブ）', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    stubBrowserForVuetify()
    stubIntersection()
    searchUsers.mockResolvedValue(found([user({ followedBy: true, bio: '本が好き' })]))
    vi.mocked(followApi.followUser).mockResolvedValue({ following: true, followerCount: 1 })
    vi.mocked(followApi.unfollowUser).mockResolvedValue({ following: false, followerCount: 0 })
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  it('開いただけでは探さず、入力する前の文言を出す', async () => {
    const { wrapper } = await mountScreen('/search?tab=users')

    expect(wrapper.text()).toContain('ユーザー名か名前で探す')
    expect(wrapper.text()).toContain(PROMPT)
    expect(searchUsers).not.toHaveBeenCalled()
  })

  it('打つのが止まって0.3秒で探し、URL に入れる（戻るは1回）', async () => {
    const { wrapper, router } = await mountScreen('/search?tab=users')
    const push = vi.spyOn(router, 'push')
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    nextMillisecond()

    await box().setValue('はな')
    await vi.advanceTimersByTimeAsync(300)
    await flushPromises()

    expect(router.currentRoute.value.query).toEqual({ tab: 'users', q: 'はな' })
    expect(searchUsers).toHaveBeenCalledTimes(1)
    expect(searchUsers).toHaveBeenCalledWith('はな', null)
    expect(push).not.toHaveBeenCalled()
    const row = wrapper.get('[data-test="user"]')
    for (const part of ['花子', '@hanako', 'フォローされています', '本が好き', 'フォローバック']) {
      expect(row.text()).toContain(part)
    }
    expect(wrapper.text()).not.toContain(PROMPT)
  })

  it.each([
    ['@@taro', '@@taro'],
    ['　＠ taro ', '＠ taro'],
  ])(
    'B-07：%j の前後の空白だけを取って API と URL に渡し、欄は打ったまま',
    async (input, query) => {
      const { router } = await mountScreen('/search?tab=users')

      await search(input)

      expect(searchUsers).toHaveBeenCalledExactlyOnceWith(query, null)
      expect(router.currentRoute.value.query).toEqual({ tab: 'users', q: query })
      expect(box().element.value).toBe(input)
    },
  )

  it('@ だけの URL では呼ばない', async () => {
    const { wrapper } = await mountScreen('/search?tab=users&q=%40')

    expect(searchUsers).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain(PROMPT)
  })

  it('B-07：全角空白と全角＠だけの直接 URL でも探さず、入力前の文言を出す', async () => {
    const { wrapper } = await mountScreen('/search?tab=users&q=%E3%80%80%EF%BC%A0%E3%80%80')

    expect(searchUsers).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain(PROMPT)
  })

  it.each([
    { whitespace: '全角空白', encoded: '%E3%80%80%40%40taro%E3%80%80' },
    { whitespace: 'U+0085', encoded: '%C2%85%40%40taro%C2%85' },
  ])('B-07：直接 URL の前後の $whitespace を除き、@@taro を送る', async ({ encoded }) => {
    await mountScreen(`/search?tab=users&q=${encoded}`)

    expect(searchUsers).toHaveBeenCalledExactlyOnceWith('@@taro', null)
    expect(box().element.value).toBe('@@taro')
  })

  it('日本語の変換中は探さず、決めると探す', async () => {
    await mountScreen('/search?tab=users')
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    nextMillisecond()

    box().element.value = 'やまだ'
    box().element.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true }))
    await vi.advanceTimersByTimeAsync(1000)
    await flushPromises()
    expect(searchUsers).not.toHaveBeenCalled()

    box().element.value = '山田'
    box().element.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true }))
    await box().trigger('compositionend')
    await vi.advanceTimersByTimeAsync(300)
    await flushPromises()

    expect(searchUsers).toHaveBeenCalledTimes(1)
    expect(searchUsers).toHaveBeenCalledWith('山田', null)
  })

  it('Enter の押しっぱなしでは、続けて送らない', async () => {
    await mountScreen('/search?tab=users&q=hana')
    const event = new KeyboardEvent('keydown', {
      key: 'Enter',
      repeat: true,
      bubbles: true,
      cancelable: true,
    })

    box().element.dispatchEvent(event)

    expect(event.defaultPrevented).toBe(true)
  })

  it('変換中の Enter では送らない', async () => {
    await mountScreen('/search?tab=users')
    const event = new KeyboardEvent('keydown', {
      key: 'Enter',
      isComposing: true,
      bubbles: true,
      cancelable: true,
    })

    box().element.dispatchEvent(event)

    expect(event.defaultPrevented).toBe(true)
  })

  it('51文字は、欄の下に文言を出して探さず、前の結果も出さない', async () => {
    const { wrapper } = await mountScreen('/search?tab=users&q=hana')
    searchUsers.mockClear()

    await search('あ'.repeat(51))

    expect(wrapper.text()).toContain(TOO_LONG)
    expect(wrapper.find('[data-test="user"]').exists()).toBe(false)
    expect(searchUsers).not.toHaveBeenCalled()
  })

  it('B-07：先頭の @ に50文字が続いても、入力した語をそのまま送る', async () => {
    const { wrapper } = await mountScreen('/search?tab=users')
    const query = `@${'あ'.repeat(50)}`

    await search(query)

    expect(wrapper.text()).not.toContain(TOO_LONG)
    expect(searchUsers).toHaveBeenCalledExactlyOnceWith(query, null)
  })

  it('B-07：先頭の @ を除いても51文字なら、長さの文言を出して送らない', async () => {
    const { wrapper, router } = await mountScreen('/search?tab=users')

    await search(`@${'あ'.repeat(51)}`)

    expect(wrapper.text()).toContain(TOO_LONG)
    expect(searchUsers).not.toHaveBeenCalled()
    expect(router.currentRoute.value.query).toEqual({ tab: 'users' })
  })

  it('読み込み中はスケルトン', async () => {
    searchUsers.mockReturnValue(new Promise(() => {}))

    const { wrapper } = await mountScreen('/search?tab=users&q=hana')

    expect(wrapper.find('.v-skeleton-loader').exists()).toBe(true)
  })

  it('見つからないときは、その言葉を入れた文言', async () => {
    searchUsers.mockResolvedValue(found([]))

    const { wrapper } = await mountScreen('/search?tab=users&q=nobody')

    expect(wrapper.get('[role="status"]').text()).toBe(
      '「nobody」に一致するユーザーは見つかりませんでした',
    )
  })

  it.each([
    { query: '@nobody', shown: 'nobody' },
    { query: '@@nobody', shown: '@nobody' },
  ])('B-07：$query が見つからない文言では「$shown」と出す', async ({ query, shown }) => {
    searchUsers.mockResolvedValue(found([]))

    const { wrapper } = await mountScreen(`/search?tab=users&q=${encodeURIComponent(query)}`)

    expect(searchUsers).toHaveBeenCalledExactlyOnceWith(query, null)
    expect(wrapper.get('[role="status"]').text()).toBe(
      `「${shown}」に一致するユーザーは見つかりませんでした`,
    )
  })

  it('失敗は「検索に失敗しました」。「もう一度試す」で読み直す', async () => {
    searchUsers.mockRejectedValueOnce(new ApiError(500, 'INTERNAL_ERROR', NETWORK_ERROR_MESSAGE))
    const { wrapper } = await mountScreen('/search?tab=users&q=hana')
    expect(wrapper.get('p[data-test="failed"]').text()).toBe(FAILED)

    await click('[data-test="retry"]')

    expect(searchUsers).toHaveBeenCalledTimes(2)
    expect(wrapper.text()).toContain('@hanako')
  })

  it('サーバーが言葉の項目の文言を返したら、それを出す', async () => {
    searchUsers.mockRejectedValue(
      new ApiError(422, 'VALIDATION_ERROR', '確認してください', { q: TOO_LONG }),
    )

    const { wrapper } = await mountScreen('/search?tab=users&q=hana')

    expect(wrapper.get('p[data-test="failed"]').text()).toBe(TOO_LONG)
  })

  it('前の言葉の返事があとから届いても、使わない', async () => {
    let finish: (page: Page) => void = () => {}
    searchUsers.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
    searchUsers.mockResolvedValue(found([user({ id: 3, username: 'jiro' })]))
    const { wrapper } = await mountScreen('/search?tab=users&q=hana')

    await search('jiro')
    finish(found([user()]))
    await flushPromises()

    expect(wrapper.text()).toContain('@jiro')
    expect(wrapper.text()).not.toContain('@hanako')
  })

  it('下まで来たら続きを読み、同じ人がもう一度来ても1回だけ出す', async () => {
    searchUsers
      .mockResolvedValueOnce(found([user()], 'next'))
      .mockResolvedValueOnce(found([user(), user({ id: 3, username: 'jiro' })]))
    const { wrapper } = await mountScreen('/search?tab=users&q=ro')

    reachBottom()
    await flushPromises()

    expect(searchUsers).toHaveBeenLastCalledWith('ro', 'next')
    expect(wrapper.findAll('[data-test="user"]')).toHaveLength(2)
  })

  it('B-07：@@taro の次ページとその再試行でも同じ語とカーソルを送る', async () => {
    searchUsers
      .mockResolvedValueOnce(found([user()], 'next'))
      .mockRejectedValueOnce(new ApiError(null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE))
      .mockResolvedValueOnce(
        found([user(), user({ id: 3, username: 'jiro', displayName: '次郎' })]),
      )
    const { wrapper } = await mountScreen('/search?tab=users&q=%40%40taro')

    reachBottom()
    await flushPromises()
    expect(wrapper.get('.sentinel [role="alert"]').text()).toBe('読み込みに失敗しました')
    const retry = wrapper.get('.sentinel button')
    expect(retry.text()).toBe('もう一度読み込む')
    await retry.trigger('click')
    await flushPromises()

    expect(searchUsers.mock.calls).toEqual([
      ['@@taro', null],
      ['@@taro', 'next'],
      ['@@taro', 'next'],
    ])
    expect(wrapper.findAll('[data-test="user"]').map((row) => row.get('a.name').text())).toEqual([
      '花子',
      '次郎',
    ])
  })

  it('B-07：@@taro の初回取得に失敗して再試行しても同じ語を送る', async () => {
    searchUsers.mockRejectedValueOnce(new ApiError(null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE))
    const { wrapper } = await mountScreen('/search?tab=users&q=%40%40taro')
    expect(wrapper.get('[data-test="failed"]').text()).toBe(FAILED)

    await click('[data-test="retry"]')

    expect(searchUsers.mock.calls).toEqual([
      ['@@taro', null],
      ['@@taro', null],
    ])
    expect(wrapper.get('[data-test="user"]').text()).toContain('@hanako')
  })

  it('名前を押すとプロフィールへ', async () => {
    const { router } = await mountScreen('/search?tab=users&q=hana')

    await click('[data-test="user"] a.name')

    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/users/hanako'))
  })

  it('打った直後に結果の人を開いても、検索の画面に戻されない', async () => {
    const { router } = await mountScreen('/search?tab=users&q=hana')
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    nextMillisecond()

    await box().setValue('hanak')
    await router.push('/no-such-page')
    await vi.advanceTimersByTimeAsync(1000)
    await flushPromises()

    expect(router.currentRoute.value.path).toBe('/no-such-page')
  })

  it('自分の行にはボタンがない', async () => {
    searchUsers.mockResolvedValue(found([user({ isMe: true })]))

    const { wrapper } = await mountScreen('/search?tab=users&q=hana')

    expect(wrapper.find('[data-test="follow-label"]').exists()).toBe(false)
  })

  it('解除しても、行は残る', async () => {
    searchUsers.mockResolvedValue(found([user({ following: true })]))
    const { wrapper } = await mountScreen('/search?tab=users&q=hana')

    await click('[data-test="user"] button')
    await click('[data-test="confirm"]')

    expect(wrapper.findAll('[data-test="user"]')).toHaveLength(1)
    expect(wrapper.get('[data-test="follow-label"]').text()).toBe('フォローする')
  })

  it('押す前に聞いた古い結果があとから届いても、ボタンは戻らない', async () => {
    let finish: (page: Page) => void = () => {}
    searchUsers
      .mockResolvedValueOnce(found([user()], 'next'))
      .mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
    const { wrapper } = await mountScreen('/search?tab=users&q=hana')
    reachBottom() // 続きを聞いている途中で押す

    await click('[data-test="user"] button')
    finish(found([user()]))
    await flushPromises()

    expect(wrapper.get('[data-test="follow-label"]').text()).toBe('フォロー中')
  })
})
