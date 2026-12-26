import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fetchCsrfToken, fetchMe, login, logout, signup } from '@/features/auth/authApi'
import { withAuthLock } from '@/shared/api/authLock'
import { api } from '@/shared/api/client'

vi.mock('@/shared/api/client', () => ({
  api: { get: vi.fn<() => Promise<unknown>>(), post: vi.fn<() => Promise<unknown>>() },
}))
vi.mock('@/shared/api/authLock', () => ({
  withAuthLock: vi.fn<(task: () => Promise<unknown>) => Promise<unknown>>(),
}))

const me = { id: 1, email: 'a@example.com', username: 'taro', displayName: 'T', iconUrl: null }

describe('authApi', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(api.get).mockResolvedValue({ data: me })
    vi.mocked(api.post).mockResolvedValue({ data: me })
    vi.mocked(withAuthLock).mockImplementation((task) => task())
  })

  it('CSRF トークンと自分の情報を聞く', async () => {
    await fetchCsrfToken()
    await expect(fetchMe()).resolves.toEqual(me)

    expect(vi.mocked(api.get).mock.calls).toEqual([['/auth/csrf'], ['/auth/me']])
  })

  it('ログインと新規登録は、入力を送って自分の情報を返す', async () => {
    const credentials = { email: 'a@example.com', password: 'password1' }
    const profile = { ...credentials, username: 'taro', displayName: 'T' }

    await expect(login(credentials)).resolves.toEqual(me)
    await expect(signup(profile)).resolves.toEqual(me)

    expect(vi.mocked(api.post).mock.calls).toEqual([
      ['/auth/login', credentials],
      ['/auth/signup', profile],
    ])
  })

  it('ログアウトは、refresh と同じ鍵を取ってから送る', async () => {
    let locked = false
    vi.mocked(withAuthLock).mockImplementation(async (task) => {
      locked = true
      const result = await task()
      locked = false
      return result
    })
    let sentWhileLocked = false
    vi.mocked(api.post).mockImplementation(async () => {
      sentWhileLocked = locked
      return { data: '' }
    })

    await logout()

    expect(api.post).toHaveBeenCalledWith('/auth/logout')
    expect(sentWhileLocked).toBe(true)
  })
})
