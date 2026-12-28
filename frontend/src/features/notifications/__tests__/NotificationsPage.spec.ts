import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'

import { useAuthStore } from '@/features/auth/authStore'
import { createAppVuetify } from '@/plugins/vuetify'
import { ApiError } from '@/shared/api/errors'
import InfiniteScroll from '@/shared/InfiniteScroll.vue'
import { useSnackbarStore } from '@/shared/snackbarStore'
import type { CursorPage } from '@/shared/useCursorList'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { me } from '../../../shared/__tests__/mountScreen'
import NotificationsPage from '../NotificationsPage.vue'
import {
  fetchNotifications,
  fetchUnreadCount,
  markNotificationsRead,
  type NotificationItem,
} from '../notificationsApi'
import { useUnreadStore } from '../unreadStore'
import { deferred, notification } from './fixtures'

vi.mock('../notificationsApi')

type Page = CursorPage<NotificationItem>
const page = (items: NotificationItem[], nextCursor: string | null = null): Page => ({
  items,
  nextCursor,
})
const READ = '2026-12-28T03:00:00.123Z'
const OLD = '2026-12-27T03:00:00.123Z'
const changed = '別のアカウントに切り替わっています。画面を読み込み直してください'
const fetch = vi.mocked(fetchNotifications)
const mark = vi.mocked(markNotificationsRead)

async function mountPage() {
  const pinia = createPinia()
  useAuthStore(pinia).user = me
  const store = useUnreadStore(pinia)
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/notifications', component: NotificationsPage },
      { path: '/:pathMatch(.*)*', component: { render: () => null } },
    ],
  })
  await router.push('/notifications')
  const wrapper = mount(NotificationsPage, {
    global: { plugins: [pinia, router, createAppVuetify()] },
    attachTo: document.body,
  })
  await flushPromises()
  return { wrapper, store, pinia }
}

type Mounted = Awaited<ReturnType<typeof mountPage>>
const rows = ({ wrapper }: Mounted) => wrapper.findAll('ul > li')
const unread = (mounted: Mounted) =>
  rows(mounted).map((row) => row.find('[data-test="unread-mark"]').exists())
const newButton = ({ wrapper }: Mounted) => wrapper.find('[data-test="new-notifications"]')

async function more({ wrapper }: Mounted) {
  wrapper.getComponent(InfiniteScroll).vm.$emit('load')
  await flushPromises()
}

async function reload(mounted: Mounted) {
  await newButton(mounted).trigger('click')
  await flushPromises()
}

describe('NotificationsPage（S-14）', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    stubBrowserForVuetify()
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    fetch.mockResolvedValue(page([notification()]))
    mark.mockResolvedValue(READ)
    vi.mocked(fetchUnreadCount).mockResolvedValue(0)
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  it('1ページ目は cursor なしで読み、ul/li に並べ、一番上の id で1回だけ既読を送る', async () => {
    fetch.mockResolvedValue(page([notification({ id: 30 }), notification({ id: 29 })]))
    const mounted = await mountPage()
    expect(fetch).toHaveBeenCalledExactlyOnceWith(null)
    expect(mark).toHaveBeenCalledExactlyOnceWith(30)
    expect(rows(mounted)).toHaveLength(2)
    expect(unread(mounted)).toEqual([true, true])
    expect(mounted.store.count).toBe(0)
    expect(fetchUnreadCount).toHaveBeenCalledTimes(1)
  })

  it('全部既読の1ページ目でも、一番上の id を1回送る', async () => {
    fetch.mockResolvedValue(page([notification({ id: 25, readAt: OLD })]))
    const mounted = await mountPage()
    expect(mark).toHaveBeenCalledExactlyOnceWith(25)
    expect(unread(mounted)).toEqual([false])
  })

  it('読み込み中には既読も新着ボタンも出さない', async () => {
    const pending = deferred<Page>()
    fetch.mockReturnValue(pending.promise)
    const mounted = await mountPage()
    mounted.store.count = 3
    await flushPromises()
    expect(mounted.wrapper.find('.v-skeleton-loader').exists()).toBe(true)
    expect(mounted.wrapper.text()).not.toContain('まだ通知はありません')
    expect(mark).not.toHaveBeenCalled()
    expect(newButton(mounted).exists()).toBe(false)
  })

  it('0件は空の文を出し、既読は送らず clear → refresh する', async () => {
    fetch.mockResolvedValue(page([]))
    const mounted = await mountPage()
    expect(mounted.wrapper.text()).toContain('まだ通知はありません')
    expect(rows(mounted)).toHaveLength(0)
    expect(mark).not.toHaveBeenCalled()
    expect(fetchUnreadCount).toHaveBeenCalledTimes(1)
    expect(mounted.store.count).toBe(0)
  })

  it('既読が成功するまでは数を残し、新着を出さず、成功時に clear → refresh する', async () => {
    const pending = deferred<string>()
    const fresh = deferred<number>()
    mark.mockReturnValue(pending.promise)
    const mounted = await mountPage()
    mounted.store.count = 8
    await flushPromises()
    expect(newButton(mounted).exists()).toBe(false)
    expect(mounted.store.count).toBe(8)
    expect(fetchUnreadCount).not.toHaveBeenCalled()
    vi.mocked(fetchUnreadCount).mockReturnValueOnce(fresh.promise)
    pending.resolve(READ)
    await flushPromises()
    expect(mounted.store.count).toBe(0)
    expect(fetchUnreadCount).toHaveBeenCalledTimes(1)
    fresh.resolve(3)
    await flushPromises()
    expect(mounted.store.count).toBe(3)
    expect(newButton(mounted).text()).toBe('新しい通知 3件')
    expect(unread(mounted)).toEqual([true])
  })

  it('既読成功前に聞いた古い未読数があとから届いても復活しない', async () => {
    const pending = deferred<string>()
    const old = deferred<number>()
    const fresh = deferred<number>()
    mark.mockReturnValue(pending.promise)
    const mounted = await mountPage()
    vi.mocked(fetchUnreadCount).mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise)
    const asking = mounted.store.refresh()
    pending.resolve(READ)
    await flushPromises()
    fresh.resolve(0)
    await flushPromises()
    old.resolve(9)
    await asking
    expect(mounted.store.count).toBe(0)
    expect(newButton(mounted).exists()).toBe(false)
    expect(fetchUnreadCount).toHaveBeenCalledTimes(2)
    expect(mark).toHaveBeenCalledExactlyOnceWith(30)
  })

  it('画面を離れたあとに既読の返事が届いても、数を消して1回聞き直す', async () => {
    const reading = deferred<string>()
    const counting = deferred<number>()
    mark.mockReturnValueOnce(reading.promise)
    vi.mocked(fetchUnreadCount).mockReturnValueOnce(counting.promise)
    const mounted = await mountPage()
    mounted.store.count = 8
    mounted.wrapper.unmount()
    expect(mark).toHaveBeenCalledExactlyOnceWith(30)
    expect(fetchUnreadCount).not.toHaveBeenCalled()

    reading.resolve(READ)
    await flushPromises()

    expect(mounted.store.count).toBe(0)
    expect(fetchUnreadCount).toHaveBeenCalledTimes(1)
    counting.resolve(2)
    await flushPromises()
    expect(mounted.store.count).toBe(2)
    expect(fetchUnreadCount).toHaveBeenCalledTimes(1)
  })

  it('続きは cursor で読み、同じ readAt のものにも色を付け、既読をもう送らない', async () => {
    fetch
      .mockResolvedValueOnce(page([notification()], 'next'))
      .mockResolvedValueOnce(
        page([
          notification({ id: 20, readAt: READ }),
          notification({ id: 19, readAt: OLD }),
          notification({ id: 18 }),
        ]),
      )
    const mounted = await mountPage()
    await more(mounted)
    expect(fetch.mock.calls).toEqual([[null], ['next']])
    expect(rows(mounted)).toHaveLength(4)
    expect(unread(mounted)).toEqual([true, true, false, true])
    expect(mark).toHaveBeenCalledExactlyOnceWith(30)
    expect(mounted.wrapper.getComponent(InfiniteScroll).props('hasMore')).toBe(false)
  })

  it('続きの読み込み中と失敗は一覧を残し、再試行でも既読を送らない', async () => {
    const pending = deferred<Page>()
    fetch.mockResolvedValueOnce(page([notification()], 'next')).mockReturnValueOnce(pending.promise)
    const mounted = await mountPage()
    await more(mounted)
    expect(rows(mounted)).toHaveLength(1)
    expect(mounted.wrapper.find('[aria-label="読み込み中"]').exists()).toBe(true)
    pending.reject(new Error('offline'))
    await flushPromises()
    expect(rows(mounted)).toHaveLength(1)
    expect(mounted.wrapper.text()).toContain('読み込みに失敗しました')
    fetch.mockResolvedValueOnce(page([notification({ id: 20, readAt: READ })]))
    const button = mounted.wrapper
      .findAll('button')
      .find((entry) => entry.text() === 'もう一度読み込む')!
    await button.trigger('click')
    await flushPromises()
    expect(fetch.mock.calls).toEqual([[null], ['next'], ['next']])
    expect(unread(mounted)).toEqual([true, true])
    expect(mark).toHaveBeenCalledExactlyOnceWith(30)
  })

  it('既読失敗は通知せず、数と未読の色を残し、送り直さず、新着も出さない', async () => {
    const pending = deferred<string>()
    mark.mockReturnValue(pending.promise)
    const mounted = await mountPage()
    mounted.store.count = 6
    pending.reject(new Error('offline'))
    await flushPromises()
    expect(mounted.store.count).toBe(6)
    expect(unread(mounted)).toEqual([true])
    expect(newButton(mounted).exists()).toBe(false)
    expect(mounted.wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(useSnackbarStore(mounted.pinia).message).toBe('')
    expect(fetchUnreadCount).not.toHaveBeenCalled()
    await more(mounted)
    expect(mark).toHaveBeenCalledExactlyOnceWith(30)
  })

  it.each([1, 99, 100])('既読後の新着 %i 件をボタンに出す', async (count) => {
    vi.mocked(fetchUnreadCount).mockResolvedValue(count)
    const mounted = await mountPage()
    expect(newButton(mounted).text()).toBe(
      `新しい通知 ${count === 100 ? '100件以上' : `${count}件`}`,
    )
    expect(
      newButton(mounted).element.compareDocumentPosition(mounted.wrapper.get('ul').element) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  })

  it('空の一覧でも新着を空の文より上に出す', async () => {
    fetch.mockResolvedValue(page([]))
    vi.mocked(fetchUnreadCount).mockResolvedValue(3)
    const mounted = await mountPage()
    expect(newButton(mounted).text()).toBe('新しい通知 3件')
    expect(mounted.wrapper.text().indexOf('新しい通知')).toBeLessThan(
      mounted.wrapper.text().indexOf('まだ通知はありません'),
    )
    expect(mark).not.toHaveBeenCalled()
  })

  it('新着0件ならボタンを出さない', async () => {
    const mounted = await mountPage()
    expect(newButton(mounted).exists()).toBe(false)
  })

  it('新着を押すと先頭へ戻し、最初から読み、前の readAt の色を捨てる', async () => {
    vi.mocked(fetchUnreadCount).mockResolvedValueOnce(3).mockResolvedValue(0)
    fetch
      .mockResolvedValueOnce(page([notification()]))
      .mockResolvedValueOnce(
        page([notification({ id: 31 }), notification({ id: 30, readAt: READ })]),
      )
    mark.mockResolvedValueOnce(READ).mockResolvedValueOnce('2026-12-28T03:01:00.000Z')
    const mounted = await mountPage()
    await reload(mounted)
    const scrolls: readonly (readonly unknown[])[] = vi.mocked(window.scrollTo).mock.calls
    expect(
      scrolls.some(([position, y]) =>
        typeof position === 'object' && position !== null && 'top' in position
          ? position.top === 0
          : position === 0 && y === 0,
      ),
    ).toBe(true)
    expect(fetch.mock.calls).toEqual([[null], [null]])
    expect(mark.mock.calls).toEqual([[30], [31]])
    expect(unread(mounted)).toEqual([true, false])
    expect(newButton(mounted).exists()).toBe(false)
  })

  it.each([false, true])(
    '続けて読み直すと古い一覧の返事を使わず、余分な既読を送らない（古い失敗=%s）',
    async (reject) => {
      const old = deferred<Page>()
      const latest = deferred<Page>()
      vi.mocked(fetchUnreadCount).mockResolvedValue(3)
      fetch
        .mockResolvedValueOnce(page([notification()]))
        .mockReturnValueOnce(old.promise)
        .mockReturnValueOnce(latest.promise)
      const mounted = await mountPage()
      // 同じボタンに続けて届くクリックを、描画更新の前に送る。
      const button = newButton(mounted)
      const first = button.trigger('click')
      const second = button.trigger('click')
      await Promise.all([first, second])
      await flushPromises()
      expect(fetch).toHaveBeenCalledTimes(3)
      latest.resolve(page([notification({ id: 40, subjectText: '新しい結果' })]))
      await flushPromises()
      expect(mark.mock.calls).toEqual([[30], [40]])
      if (reject) old.reject(new Error('古い失敗'))
      else
        old.resolve(
          page([
            notification({
              id: 35,
              actor: { id: 3, username: 'old', displayName: '古い結果', iconUrl: null },
            }),
          ]),
        )
      await flushPromises()
      expect(rows(mounted)).toHaveLength(1)
      expect(mounted.wrapper.text()).not.toContain('古い結果')
      expect(mounted.wrapper.find('[role="alert"]').exists()).toBe(false)
      expect(mark.mock.calls).toEqual([[30], [40]])
    },
  )

  it.each([
    new ApiError(500, 'INTERNAL_ERROR', 'サーバーの詳細'),
    new ApiError(null, 'NETWORK_ERROR', '通信の詳細'),
    new ApiError(409, 'USER_CHANGED', changed),
  ])('一覧失敗 $code の文言と再読み込み', async (error) => {
    fetch.mockRejectedValueOnce(error)
    const mounted = await mountPage()
    expect(mounted.wrapper.get('[role="alert"]').text()).toBe(
      error.code === 'USER_CHANGED' ? changed : '読み込みに失敗しました',
    )
    expect(mounted.wrapper.get('[data-test="reload-notifications"]').text()).toBe(
      'もう一度読み込む',
    )
    expect(mark).not.toHaveBeenCalled()
    expect(newButton(mounted).exists()).toBe(false)
    await mounted.wrapper.get('[data-test="reload-notifications"]').trigger('click')
    await flushPromises()
    expect(fetch.mock.calls).toEqual([[null], [null]])
    expect(mark).toHaveBeenCalledExactlyOnceWith(30)
    expect(rows(mounted)).toHaveLength(1)
  })
})
