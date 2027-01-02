import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchPostableGroups, type GroupOption } from '@/features/groups/groupsApi'

vi.mock('@/features/groups/groupsApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/groups/groupsApi')>()),
  fetchPostableGroups: vi.fn<() => Promise<GroupOption[]>>(),
}))

import * as authApi from '@/features/auth/authApi'
import LoginPage from '@/features/auth/LoginPage.vue'
import { ApiError } from '@/shared/api/errors'
import { mountPage } from './mountPage'

vi.mock('@/features/auth/authApi')

const me = { id: 1, email: 'a@example.com', username: 'taro', displayName: 'T', iconUrl: null }
const credentials = { email: 'a@example.com', password: 'password1' }
const INVALID = 'メールアドレスまたはパスワードが正しくありません'
const EXPIRED = 'ログインの有効期限が切れました。もう一度ログインしてください'

describe('ログイン画面（S-01）', () => {
  enableAutoUnmount(afterEach)

  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(fetchPostableGroups).mockResolvedValue([])
    vi.mocked(authApi.login).mockResolvedValue(me)
  })

  it('メールアドレス・パスワード・「ログイン」・新規登録へのリンクがある', async () => {
    const { wrapper, input } = await mountPage(LoginPage, '/login')

    expect(wrapper.get('h1').text()).toBe('ログイン')
    expect(input('email').attributes('autocomplete')).toBe('email')
    expect(input('password').attributes('autocomplete')).toBe('current-password')
    expect(input('password').attributes('type')).toBe('password')
    expect(wrapper.get('button[type="submit"]').text()).toBe('ログイン')
    expect(wrapper.get('a[href="/signup"]').text()).toBe('新規登録')
    expect(wrapper.text()).not.toContain(EXPIRED)
  })

  it('入力の誤りでは API を呼ばず、欄の下に文言を出して、最初の誤りの欄へ移る', async () => {
    const { wrapper, input, submit } = await mountPage(LoginPage, '/login')

    await submit()

    expect(authApi.login).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('メールアドレスの形式で入力してください')
    expect(document.activeElement).toBe(input('email').element)
  })

  it.each([
    ['/login', '/'],
    ['/login?redirect=%2F%3Fx%3D1', '/?x=1'],
    ['/login?redirect=%2F%2Fexample.com', '/'],
  ])('%s でログインすると %s へ移る', async (from, to) => {
    const { router, fill, submit } = await mountPage(LoginPage, from)

    await fill(credentials)
    await submit()

    expect(authApi.login).toHaveBeenCalledWith(credentials)
    // 移る先の画面は、そのとき読み込む。忙しい PC では、初めの1秒では足りないことがある
    await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe(to), { timeout: 3000 })
  })

  it.each([
    [401, 'INVALID_CREDENTIALS', INVALID],
    [429, 'TOO_MANY_LOGIN_ATTEMPTS', 'しばらくしてから再度お試しください'],
  ])('%i では文言を出し、パスワードの欄を空にする', async (status, code, message) => {
    vi.mocked(authApi.login).mockRejectedValue(new ApiError(status, code, message))
    const { wrapper, router, input, fill, submit } = await mountPage(LoginPage, '/login')

    await fill(credentials)
    await submit()

    expect(wrapper.get('[role="alert"]').text()).toContain(message)
    expect(input('password').element.value).toBe('')
    expect(input('email').element.value).toBe(credentials.email)
    expect(router.currentRoute.value.path).toBe('/login')
  })

  it('通信の失敗では、パスワードを残す', async () => {
    vi.mocked(authApi.login).mockRejectedValue(
      new ApiError(null, 'NETWORK_ERROR', '通信に失敗しました。時間をおいて再度お試しください'),
    )
    const { wrapper, input, fill, submit } = await mountPage(LoginPage, '/login')

    await fill(credentials)
    await submit()

    expect(wrapper.text()).toContain('通信に失敗しました')
    expect(input('password').element.value).toBe(credentials.password)
  })

  it('B-09：ログインの500では操作に合った文言を出し、パスワードを残す', async () => {
    vi.mocked(authApi.login).mockRejectedValue(
      new ApiError(500, 'INTERNAL_ERROR', 'サーバー内部の文言'),
    )
    const { wrapper, input, fill, submit } = await mountPage(LoginPage, '/login')

    await fill(credentials)
    await submit()

    expect(authApi.login).toHaveBeenCalledTimes(1)
    expect(input('password').element.value).toBe(credentials.password)
    expect(wrapper.get('[role="alert"]').text()).toBe(
      'ログインに失敗しました。時間をおいて再度お試しください',
    )
    expect(wrapper.text()).not.toContain('サーバー内部の文言')
  })

  it('送っているあいだは、ボタンを押せず、2回送らない', async () => {
    let finish = () => {}
    vi.mocked(authApi.login).mockImplementation(
      () => new Promise((resolve) => (finish = () => resolve(me))),
    )
    const { wrapper, fill, submit } = await mountPage(LoginPage, '/login')

    await fill(credentials)
    await submit()
    await submit()

    expect(authApi.login).toHaveBeenCalledTimes(1)
    expect(wrapper.get('button[type="submit"]').attributes('disabled')).toBeDefined()
    finish()
    await flushPromises()
  })

  it('期限切れで来たときは、文言を出す', async () => {
    const { wrapper } = await mountPage(LoginPage, '/login', true)

    expect(wrapper.text()).toContain(EXPIRED)
  })

  it('退会して来たときは「退会しました」を知らせの欄で出し、期限切れの文は出さない', async () => {
    // 期限切れの知らせと同じ形（type="info"・variant="tonal"）
    const shape = ['v-alert', 'text-info', 'v-alert--variant-tonal']
    const expired = await mountPage(LoginPage, '/login', true)
    expect(expired.wrapper.get('.v-alert').classes()).toEqual(expect.arrayContaining(shape))

    const { wrapper } = await mountPage(LoginPage, '/login', false, true)

    // テストでは、v-alert に付けた data-test は外側の要素に付くので、目印と形は別々に見る
    expect(wrapper.get('[data-test="withdrawn"]').text()).toBe('退会しました')
    const alerts = wrapper.findAll('.v-alert')
    expect(alerts).toHaveLength(1)
    expect(alerts[0]!.text()).toBe('退会しました')
    expect(alerts[0]!.classes()).toEqual(expect.arrayContaining(shape))
    expect(wrapper.text()).not.toContain(EXPIRED)
  })

  it('ふだんは、「退会しました」も期限切れの文も出さない', async () => {
    const { wrapper } = await mountPage(LoginPage, '/login')

    expect(wrapper.find('[data-test="withdrawn"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('退会しました')
    expect(wrapper.text()).not.toContain(EXPIRED)
  })

  it.each([
    [true, true],
    [false, false],
  ])('変換中=%s の Enter では送らない', async (isComposing, prevented) => {
    const { input } = await mountPage(LoginPage, '/login')
    const event = new KeyboardEvent('keydown', {
      key: 'Enter',
      isComposing,
      bubbles: true,
      cancelable: true,
    })

    input('email').element.dispatchEvent(event)

    // Enter の初期の動き（フォームを送る）を止めたかどうか
    expect(event.defaultPrevented).toBe(prevented)
  })
})
