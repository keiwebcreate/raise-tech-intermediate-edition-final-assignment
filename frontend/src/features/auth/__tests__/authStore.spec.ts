import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import * as authApi from '@/features/auth/authApi'
import { useAuthStore } from '@/features/auth/authStore'
import { ApiError } from '@/shared/api/errors'

vi.mock('@/features/auth/authApi')

const me = {
  id: 1,
  email: 'a@example.com',
  username: 'taro',
  displayName: 'たろう',
  iconUrl: null,
}
const unauthenticated = new ApiError(401, 'UNAUTHENTICATED', 'ログインしてください')
const serverError = new ApiError(500, 'INTERNAL_ERROR', '失敗')

describe('authStore', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    setActivePinia(createPinia())
  })

  it('起動では CSRF トークンをもらってから、自分の情報を聞く', async () => {
    const calls: string[] = []
    vi.mocked(authApi.fetchCsrfToken).mockImplementation(async () => {
      calls.push('csrf')
    })
    vi.mocked(authApi.fetchMe).mockImplementation(async () => {
      calls.push('me')
      return me
    })
    const auth = useAuthStore()
    expect(auth.status).toBe('checking')

    await auth.ensureChecked()

    expect(calls).toEqual(['csrf', 'me'])
    expect(auth.status).toBe('ready')
    expect(auth.user).toEqual(me)
  })

  it('何度呼んでも、確かめるのは1回', async () => {
    vi.mocked(authApi.fetchMe).mockResolvedValue(me)
    const auth = useAuthStore()

    await Promise.all([auth.ensureChecked(), auth.ensureChecked()])
    await auth.ensureChecked()

    expect(authApi.fetchMe).toHaveBeenCalledTimes(1)
  })

  it('401 なら、ログインしていない状態で確認済み（期限切れの文言は出さない）', async () => {
    vi.mocked(authApi.fetchMe).mockRejectedValue(unauthenticated)
    const auth = useAuthStore()

    await auth.ensureChecked()

    expect(auth.status).toBe('ready')
    expect(auth.user).toBeNull()
    expect(auth.sessionExpired).toBe(false)
  })

  it('500 は「失敗」', async () => {
    vi.mocked(authApi.fetchMe).mockRejectedValue(serverError)
    const auth = useAuthStore()

    await auth.ensureChecked()

    expect(auth.status).toBe('failed')
  })

  it('CSRF トークンがもらえなければ「失敗」で、自分の情報は聞かない', async () => {
    vi.mocked(authApi.fetchCsrfToken).mockRejectedValue(serverError)
    const auth = useAuthStore()

    await auth.ensureChecked()

    expect(auth.status).toBe('failed')
    expect(authApi.fetchMe).not.toHaveBeenCalled()
  })

  it('確かめ直すあいだは、前のユーザーを残さない', async () => {
    vi.mocked(authApi.fetchMe).mockResolvedValue(me)
    const auth = useAuthStore()
    await auth.ensureChecked()

    const rechecking = auth.recheck()

    expect(auth.user).toBeNull()
    expect(auth.status).toBe('checking')
    await rechecking
    expect(auth.user).toEqual(me)
  })

  it.each(['login', 'signup'] as const)('%s に成功するとログイン中になる', async (action) => {
    vi.mocked(authApi[action]).mockResolvedValue(me)
    const auth = useAuthStore()
    auth.expire()

    await auth[action]({ email: 'a@example.com', password: 'password1' } as never)

    expect(auth.user).toEqual(me)
    expect(auth.sessionExpired).toBe(false)
  })

  it('ログインに失敗したら、その失敗を返して、ログインしていないまま', async () => {
    vi.mocked(authApi.login).mockRejectedValue(unauthenticated)
    const auth = useAuthStore()

    await expect(auth.login({ email: 'a@example.com', password: 'x' })).rejects.toBe(
      unauthenticated,
    )

    expect(auth.user).toBeNull()
  })

  it('ログアウトするとユーザーがいなくなる', async () => {
    vi.mocked(authApi.login).mockResolvedValue(me)
    const auth = useAuthStore()
    await auth.login({ email: 'a@example.com', password: 'password1' })

    await auth.logout()

    expect(authApi.logout).toHaveBeenCalledTimes(1)
    expect(auth.user).toBeNull()
  })

  it('ログアウトに失敗したら、ログイン中のまま', async () => {
    vi.mocked(authApi.login).mockResolvedValue(me)
    vi.mocked(authApi.logout).mockRejectedValue(serverError)
    const auth = useAuthStore()
    await auth.login({ email: 'a@example.com', password: 'password1' })

    await expect(auth.logout()).rejects.toBe(serverError)

    expect(auth.user).toEqual(me)
  })

  describe('プロフィールを直したあと', () => {
    const changed = { displayName: '山田', iconUrl: 'http://127.0.0.1:9091/icons/a.webp' }

    it('ログイン中の人の名前とアイコンを替える（ほかはそのまま）', () => {
      const auth = useAuthStore()
      auth.user = me

      auth.updateProfile({ id: 1, ...changed })

      expect(auth.user).toEqual({ ...me, ...changed })
    })

    // 保存の返事を待つ間に別の人になっていたら、その人の名前は変えない
    it('送ったのがログイン中の人でなければ、何もしない', () => {
      const auth = useAuthStore()
      auth.user = { ...me, id: 2 }

      auth.updateProfile({ id: 1, ...changed })

      expect(auth.user).toEqual({ ...me, id: 2 })

      auth.user = null
      auth.updateProfile({ id: 1, ...changed })
      expect(auth.user).toBeNull()
    })
  })
})
