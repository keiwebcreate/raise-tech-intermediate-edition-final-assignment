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

  it('先頭の @ を取って探し、欄は打ったまま', async () => {
    const { router } = await mountScreen('/search?tab=users')

    await search('　＠ taro ')

    expect(router.currentRoute.value.query).toEqual({ tab: 'users', q: 'taro' })
    expect(searchUsers).toHaveBeenCalledWith('taro', null)
    expect(box().element.value).toBe('　＠ taro ')
  })

  it('@ だけの URL では呼ばない', async () => {
    const { wrapper } = await mountScreen('/search?tab=users&q=%40')

    expect(searchUsers).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain(PROMPT)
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
