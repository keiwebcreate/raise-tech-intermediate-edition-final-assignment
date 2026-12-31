import { flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'

import App from '@/App.vue'
import { useAuthStore } from '@/features/auth/authStore'
import * as timelineApi from '@/features/timeline/timelineApi'
import { fetchUnreadCount } from '@/features/notifications/notificationsApi'
import { createAppVuetify } from '@/plugins/vuetify'
import { routes } from '@/router'
import { reloadPage } from '@/shared/reload'
import { stubBrowserForVuetify } from '../shared/__tests__/browserStubs'

vi.mock('@/features/timeline/timelineApi')
vi.mock('@/features/notifications/notificationsApi')
vi.mock('@/shared/reload')

const me = { id: 1, email: 'a@example.com', username: 'taro', displayName: 'T', iconUrl: null }

async function mountAt(path: string, status: 'checking' | 'ready' | 'failed', loggedIn = false) {
  const pinia = createPinia()
  const auth = useAuthStore(pinia)
  auth.status = status
  if (loggedIn) auth.user = me
  const router = createRouter({ history: createMemoryHistory(), routes })
  await router.push(path)
  const wrapper = mount(App, { global: { plugins: [pinia, router, createAppVuetify()] } })
  await flushPromises()
  return { wrapper, router, auth }
}

describe('App', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(fetchUnreadCount).mockResolvedValue(0)
    stubBrowserForVuetify()
    vi.mocked(timelineApi.fetchTimeline).mockResolvedValue({ items: [], nextCursor: null })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('ログインの状態を確かめているあいだは、読み込み中の表示だけ', async () => {
    const { wrapper } = await mountAt('/no-such-page', 'checking')

    expect(wrapper.find('[aria-label="読み込み中"]').exists()).toBe(true)
    expect(wrapper.text()).not.toContain('ページが見つかりません')
  })

  it('確かめに失敗したら、文言と「もう一度読み込む」', async () => {
    const { wrapper } = await mountAt('/no-such-page', 'failed')

    expect(wrapper.text()).toContain('読み込みに失敗しました')
    expect(wrapper.text()).not.toContain('ページが見つかりません')

    const button = wrapper.get('button')
    expect(button.text()).toBe('もう一度読み込む')
    await button.trigger('click')
    expect(reloadPage).toHaveBeenCalledTimes(1)
  })

  it('ログインしていれば、メニューと画面の名前を付けて、ホームを出す', async () => {
    const { wrapper } = await mountAt('/', 'ready', true)

    await vi.waitFor(() => expect(wrapper.text()).toContain('まだ投稿がありません'))
    expect(wrapper.get('h1').text()).toBe('ホーム')
    expect(wrapper.find('nav[aria-label="メニュー"]').exists()).toBe(true)
  })

  // ログアウト・期限切れの一瞬、前の画面を作り直さない（#143）
  it('ログインが要る画面で未ログインなら、読み込み中だけで、中身を読みに行かない', async () => {
    const { wrapper } = await mountAt('/', 'ready')

    expect(wrapper.find('[aria-label="読み込み中"]').exists()).toBe(true)
    expect(timelineApi.fetchTimeline).not.toHaveBeenCalled()
  })

  it('開いている間に user が空になっても、画面を作り直さず、読み込み中だけにする', async () => {
    const { wrapper, auth } = await mountAt('/', 'ready', true)
    await vi.waitFor(() => expect(wrapper.text()).toContain('まだ投稿がありません'))
    const calls = vi.mocked(timelineApi.fetchTimeline).mock.calls.length

    auth.user = null
    await flushPromises()

    expect(timelineApi.fetchTimeline).toHaveBeenCalledTimes(calls)
    expect(wrapper.find('[aria-label="読み込み中"]').exists()).toBe(true)
  })

  it.each([
    ['/login', 'ログイン'],
    ['/no-such-page', 'ページが見つかりません'],
  ])('%s は未ログインでも、読み込み中にせずに出す', async (path, text) => {
    const { wrapper } = await mountAt(path, 'ready')

    await vi.waitFor(() => expect(wrapper.text()).toContain(text))
    expect(wrapper.find('[aria-label="読み込み中"]').exists()).toBe(false)
  })

  it('ログイン画面には、メニューを出さない', async () => {
    const { wrapper } = await mountAt('/login', 'ready')

    await vi.waitFor(() => expect(wrapper.find('form').exists()).toBe(true))
    expect(wrapper.find('nav').exists()).toBe(false)
  })

  it('見つからない画面（S-19）：文言を出し、「ホームへ戻る」でホームへ移る', async () => {
    const { wrapper, router } = await mountAt('/no-such-page', 'ready')
    expect(wrapper.text()).toContain('ページが見つかりません')

    const link = wrapper.get('a')
    expect(link.text()).toBe('ホームへ戻る')
    expect(link.find('svg').exists()).toBe(true)
    await link.trigger('click')
    // ホームの画面は import() で遅れて読むので、移り終わるまで待つ
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/'))
  })
})
