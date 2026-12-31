import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'

import * as authApi from '@/features/auth/authApi'
import { useAuthStore } from '@/features/auth/authStore'
import { installAuthGuard } from '@/features/auth/guard'
import { routes } from '@/router'
import { ApiError } from '@/shared/api/errors'

vi.mock('@/features/auth/authApi')

// 「期限切れ」と「別の人に切り替わった」の知らせを、テストから起こせるようにする
const client = vi.hoisted(() => ({
  expire: () => {},
  userChanged: (() => {}) as (message: string) => void,
}))
vi.mock('@/shared/api/client', () => ({
  api: {},
  identifyUser: vi.fn<(getId: () => number | null) => void>(),
  onSessionExpired: (handler: () => void) => {
    client.expire = handler
  },
  onUserChanged: (handler: (message: string) => void) => {
    client.userChanged = handler
  },
}))

const me = {
  id: 1,
  email: 'a@example.com',
  username: 'taro',
  displayName: 'たろう',
  iconUrl: null,
}
const unauthenticated = new ApiError(401, 'UNAUTHENTICATED', 'ログインしてください')

describe('installAuthGuard', () => {
  let router: Router
  let uninstall: () => void

  beforeEach(() => {
    vi.resetAllMocks()
    const pinia = createPinia()
    setActivePinia(pinia)
    router = createRouter({ history: createMemoryHistory(), routes })
    uninstall = installAuthGuard(router, pinia)
  })
  afterEach(() => {
    uninstall()
  })

  const loggedIn = () => vi.mocked(authApi.fetchMe).mockResolvedValue(me)
  const loggedOut = () => vi.mocked(authApi.fetchMe).mockRejectedValue(unauthenticated)
  const currentPath = () => router.currentRoute.value.fullPath

  function showAgainFromCache(persisted: boolean) {
    const event = new Event('pageshow')
    Object.defineProperty(event, 'persisted', { value: persisted })
    window.dispatchEvent(event)
    return flushPromises()
  }

  it('ログインしていない人が / を開くと、ログイン画面へ', async () => {
    loggedOut()

    await router.push('/')

    expect(currentPath()).toBe('/login')
  })

  it('開こうとしていた画面は redirect に残す', async () => {
    loggedOut()

    await router.push('/?x=1')

    expect(router.currentRoute.value.path).toBe('/login')
    expect(router.currentRoute.value.query.redirect).toBe('/?x=1')
  })

  it.each(['/login', '/signup'])('ログインしている人が %s を開くと、ホームへ', async (path) => {
    loggedIn()

    await router.push(path)

    expect(currentPath()).toBe('/')
  })

  it.each(['/login', '/signup', '/no-such-page'])(
    'ログインしていない人も %s は開ける',
    async (path) => {
      loggedOut()

      await router.push(path)

      expect(currentPath()).toBe(path)
    },
  )

  it('ログインしている人は、ホームを開ける', async () => {
    loggedIn()

    await router.push('/')

    expect(currentPath()).toBe('/')
  })

  it('確かめに失敗したときは、ログイン画面へ移さない', async () => {
    vi.mocked(authApi.fetchMe).mockRejectedValue(new ApiError(500, 'INTERNAL_ERROR', '失敗'))

    await router.push('/')

    expect(currentPath()).toBe('/')
  })

  it('ログイン中に期限が切れたら、ログイン画面へ移して知らせる', async () => {
    loggedIn()
    await router.push('/?x=1')

    client.expire()
    await flushPromises()

    expect(router.currentRoute.value.path).toBe('/login')
    expect(router.currentRoute.value.query.redirect).toBe('/?x=1')
    expect(useAuthStore().sessionExpired).toBe(true)
  })

  it.each([
    ['/search?tab=users&q=abc', '/search?tab=users'],
    ['/search?q=abc', '/search'],
    [
      '/search?tab=hashtags&q=%E8%AA%AD%E6%9B%B8&label=%E6%9C%AC',
      '/search?tab=hashtags&label=%E6%9C%AC',
    ],
  ])('期限が切れたら検索語を引き継がない (%s)', async (path, redirect) => {
    loggedIn()
    await router.push(path)
    client.expire()
    await flushPromises()

    expect(router.currentRoute.value.path).toBe('/login')
    expect(router.currentRoute.value.query.redirect).toBe(redirect)
  })

  it('開いたばかりの人（ログインしていない）には、期限切れを知らせない', async () => {
    loggedOut()
    await router.push('/signup')

    client.expire()
    await flushPromises()

    expect(currentPath()).toBe('/signup')
    expect(useAuthStore().sessionExpired).toBe(false)
  })

  it('別の人に切り替わった知らせが来たら、userChangedStore がその文を持つ（#143）', async () => {
    const MESSAGE = '別のアカウントに切り替わっています。ページを読み込み直してください'
    loggedIn()
    await router.push('/')
    // 未実装でも、ほかの例が動くように、この例の中で読む
    const modulePath = '../../../shared/userChangedStore'
    const { useUserChangedStore } = await import(/* @vite-ignore */ modulePath)

    client.userChanged(MESSAGE)

    expect(useUserChangedStore().message).toBe(MESSAGE)
  })

  it('「戻る」で凍った画面が戻ったら確かめ直し、ログアウト済みならログイン画面へ', async () => {
    loggedIn()
    await router.push('/')
    loggedOut()

    await showAgainFromCache(true)

    expect(currentPath()).toBe('/login')
    expect(useAuthStore().user).toBeNull()
  })

  it('凍った画面が戻ったときに、ログインしていればホームへ', async () => {
    loggedOut()
    await router.push('/login')
    loggedIn()

    await showAgainFromCache(true)

    expect(currentPath()).toBe('/')
  })

  it('ふつうの表示の pageshow では、確かめ直さない', async () => {
    loggedIn()
    await router.push('/')

    await showAgainFromCache(false)

    expect(authApi.fetchMe).toHaveBeenCalledTimes(1)
  })
})
