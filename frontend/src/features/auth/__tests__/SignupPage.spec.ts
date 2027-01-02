import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchPostableGroups, type GroupOption } from '@/features/groups/groupsApi'

vi.mock('@/features/groups/groupsApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/groups/groupsApi')>()),
  fetchPostableGroups: vi.fn<() => Promise<GroupOption[]>>(),
}))

import * as authApi from '@/features/auth/authApi'
import SignupPage from '@/features/auth/SignupPage.vue'
import { ApiError } from '@/shared/api/errors'
import { mountPage } from './mountPage'

vi.mock('@/features/auth/authApi')

const me = { id: 1, email: 'a@example.com', username: 'taro', displayName: 'T', iconUrl: null }
const form = {
  email: 'a@example.com',
  username: 'taro',
  displayName: 'たろう',
  password: 'password1',
  passwordConfirmation: 'password1',
}

describe('新規登録画面（S-02）', () => {
  enableAutoUnmount(afterEach)

  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(fetchPostableGroups).mockResolvedValue([])
    vi.mocked(authApi.signup).mockResolvedValue(me)
  })

  it.each(['\u3164', '\u200B', '\u2800', '　\u3164 \u200B\u2800'])(
    '見えない文字だけの表示名 %o は登録せず、欄へ戻す',
    async (displayName) => {
      const { wrapper, input, fill, submit } = await mountPage(SignupPage, '/signup')
      await fill({ ...form, displayName })
      await submit()
      expect(authApi.signup).not.toHaveBeenCalled()
      expect(wrapper.text()).toContain('表示名を入力してください')
      expect(document.activeElement).toBe(input('displayName').element)
    },
  )

  it('項目が画面設計の順に並び、ログインへのリンクがある', async () => {
    const { wrapper, input } = await mountPage(SignupPage, '/signup')

    expect(wrapper.get('h1').text()).toBe('新規登録')
    expect(wrapper.findAll('input').map((field) => field.attributes('name'))).toEqual([
      'email',
      'username',
      'displayName',
      'password',
      'passwordConfirmation',
    ])
    expect(wrapper.findAll('input').map((field) => field.attributes('autocomplete'))).toEqual([
      'email',
      'username',
      'nickname',
      'new-password',
      'new-password',
    ])
    expect(input('passwordConfirmation').attributes('type')).toBe('password')
    expect(wrapper.text()).toContain('パスワード（確認）')
    expect(wrapper.get('button[type="submit"]').text()).toBe('登録する')
    expect(wrapper.get('a[href="/login"]').text()).toBe('ログイン')
  })

  it('確認のパスワードが違うと、API を呼ばず、その欄へ移る', async () => {
    const { wrapper, input, fill, submit } = await mountPage(SignupPage, '/signup')

    await fill({ ...form, passwordConfirmation: 'password2' })
    await submit()

    expect(authApi.signup).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('パスワードが一致しません')
    expect(document.activeElement).toBe(input('passwordConfirmation').element)
  })

  it('確認の欄を除いて送り、ホームへ移る', async () => {
    const { router, fill, submit } = await mountPage(SignupPage, '/signup?redirect=%2F%3Fx%3D1')

    await fill(form)
    await submit()

    expect(authApi.signup).toHaveBeenCalledWith({
      email: form.email,
      username: form.username,
      displayName: form.displayName,
      password: form.password,
    })
    // ホームの部品はこのとき初めて読み込む。ほかのチェックと同時に流すと、初期の1秒では足りないことがある
    await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/'), { timeout: 5000 })
  })

  it('サーバーの項目ごとの誤りは、その欄の下に出す', async () => {
    vi.mocked(authApi.signup).mockRejectedValue(
      new ApiError(422, 'VALIDATION_ERROR', '入力内容を確認してください', {
        email: 'このメールアドレスは登録済みです',
        username: 'このユーザー名は使われています',
      }),
    )
    const { wrapper, input, fill, submit } = await mountPage(SignupPage, '/signup')

    await fill(form)
    await submit()

    expect(wrapper.text()).toContain('このメールアドレスは登録済みです')
    expect(wrapper.text()).toContain('このユーザー名は使われています')
    expect(wrapper.text()).not.toContain('入力内容を確認してください')
    expect(document.activeElement).toBe(input('email').element)
  })

  it('通信の失敗は、カードの上に出す', async () => {
    vi.mocked(authApi.signup).mockRejectedValue(
      new ApiError(null, 'NETWORK_ERROR', '通信に失敗しました。時間をおいて再度お試しください'),
    )
    const { wrapper, fill, submit } = await mountPage(SignupPage, '/signup')

    await fill(form)
    await submit()

    expect(wrapper.get('[role="alert"]').text()).toBe(
      '通信に失敗しました。時間をおいて再度お試しください',
    )
  })

  it('B-09：新規登録の500では操作に合った文言を出す', async () => {
    vi.mocked(authApi.signup).mockRejectedValue(
      new ApiError(500, 'INTERNAL_ERROR', 'サーバー内部の文言'),
    )
    const { wrapper, fill, submit } = await mountPage(SignupPage, '/signup')

    await fill(form)
    await submit()

    expect(authApi.signup).toHaveBeenCalledTimes(1)
    expect(wrapper.get('[role="alert"]').text()).toBe(
      '登録に失敗しました。時間をおいて再度お試しください',
    )
    expect(wrapper.text()).not.toContain('サーバー内部の文言')
  })

  it('送っているあいだは、2回送らない', async () => {
    let finish = () => {}
    vi.mocked(authApi.signup).mockImplementation(
      () => new Promise((resolve) => (finish = () => resolve(me))),
    )
    const { fill, submit } = await mountPage(SignupPage, '/signup')

    await fill(form)
    await submit()
    await submit()

    expect(authApi.signup).toHaveBeenCalledTimes(1)
    finish()
    await flushPromises()
  })
})
