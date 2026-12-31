import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { watch } from 'vue'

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

  describe('退会（#122）', () => {
    const other = { ...me, id: 2, username: 'jiro' }
    const credentials = { email: 'a@example.com', password: 'password1' } as never

    function loggedIn() {
      const auth = useAuthStore()
      auth.user = me
      return auth
    }

    // 返事をテストから決める退会
    function held() {
      let resolve!: () => void
      vi.mocked(authApi.withdraw).mockReturnValue(new Promise<void>((done) => (resolve = done)))
      return { resolve: () => resolve() }
    }

    it('初めは「退会しました」を出さない', () => {
      expect(useAuthStore().withdrawn).toBe(false)
    })

    it('ログインしていなければ、送らずに 401 UNAUTHENTICATED で失敗する', async () => {
      const auth = useAuthStore()

      const failure = await auth.withdraw('password1').then(
        () => null,
        (error: unknown) => error,
      )

      expect(failure).toBeInstanceOf(ApiError)
      expect(failure).toMatchObject({ status: 401, code: 'UNAUTHENTICATED' })
      expect(authApi.withdraw).not.toHaveBeenCalled()
      expect(auth.withdrawn).toBe(false)
    })

    it('204 なら、user を空にして「退会しました」の印を立てる（期限切れではない）', async () => {
      const auth = loggedIn()
      auth.sessionExpired = true

      await auth.withdraw(' password1 ')

      expect(authApi.withdraw).toHaveBeenCalledExactlyOnceWith(' password1 ')
      expect(auth.user).toBeNull()
      expect(auth.sessionExpired).toBe(false)
      expect(auth.withdrawn).toBe(true)
    })

    // user が空になると画面が作り直されるので、ログイン画面が出る時には印がないといけない
    it('user を空にするより先に、「退会しました」の印を立てる', async () => {
      const auth = loggedIn()
      const seen: boolean[] = []
      watch(
        () => auth.user,
        () => seen.push(auth.withdrawn),
        { flush: 'sync' },
      )

      await auth.withdraw('password1')

      expect(seen).toEqual([true])
    })

    it('送っている間の expire() は何もせず、届いた 204 で退会になる', async () => {
      const auth = loggedIn()
      const reply = held()
      const sending = auth.withdraw('password1')

      auth.expire()

      expect(auth.user).toEqual(me)
      expect(auth.sessionExpired).toBe(false)
      reply.resolve()
      await sending
      expect(auth.user).toBeNull()
      expect(auth.sessionExpired).toBe(false)
      expect(auth.withdrawn).toBe(true)
    })

    it('送っている間でも、別の人になっていれば expire() は効く', () => {
      const auth = loggedIn()
      held()
      void auth.withdraw('password1')
      auth.user = other

      auth.expire()

      expect(auth.user).toBeNull()
      expect(auth.sessionExpired).toBe(true)
    })

    it.each([
      [
        '422',
        new ApiError(422, 'VALIDATION_ERROR', '誤り', {
          password: 'パスワードが正しくありません',
        }),
      ],
      ['429', new ApiError(429, 'TOO_MANY_LOGIN_ATTEMPTS', 'しばらくしてから再度お試しください')],
      ['409', new ApiError(409, 'USER_CHANGED', '別の人です')],
      ['403', new ApiError(403, 'CSRF_TOKEN_INVALID', '画面を読み込み直してください')],
      ['500', serverError],
      ['502', new ApiError(502, 'UNKNOWN', '中継の失敗')],
      ['通信の失敗', new ApiError(null, 'NETWORK_ERROR', '通信に失敗しました')],
    ])('%s はそのまま投げて user を残し、そのあとの expire() は効く', async (_name, failure) => {
      vi.mocked(authApi.withdraw).mockRejectedValue(failure)
      const auth = loggedIn()

      await expect(auth.withdraw('password1')).rejects.toBe(failure)

      expect(auth.user).toEqual(me)
      expect(auth.sessionExpired).toBe(false)
      expect(auth.withdrawn).toBe(false)
      auth.expire()
      expect(auth.user).toBeNull()
      expect(auth.sessionExpired).toBe(true)
    })

    // 実際には、更新が 401 になった時（送っている間）にも expire() が呼ばれる
    it('401 は期限切れにして、失敗をそのまま投げる', async () => {
      const auth = loggedIn()
      vi.mocked(authApi.withdraw).mockImplementation(async () => {
        auth.expire()
        throw unauthenticated
      })

      await expect(auth.withdraw('password1')).rejects.toBe(unauthenticated)

      expect(auth.user).toBeNull()
      expect(auth.sessionExpired).toBe(true)
      expect(auth.withdrawn).toBe(false)
    })

    // 返事が捨てられると、退会の処理は終わらない。次のログインの期限切れを止めないこと
    it.each([
      ['login', '別の人', other],
      ['login', '同じ人', me],
      ['signup', '別の人', other],
      ['signup', '同じ人', me],
    ] as const)(
      '返事が来ないまま %s で%sがログインしたら、expire() は効く',
      async (action, _who, next) => {
        const auth = loggedIn()
        held()
        void auth.withdraw('password1')
        vi.mocked(authApi[action]).mockResolvedValue(next)
        await auth[action](credentials)

        auth.expire()

        expect(auth.user).toBeNull()
        expect(auth.sessionExpired).toBe(true)
      },
    )

    it.each(['login', 'signup', 'expire'] as const)(
      '%s で「退会しました」の印は消える',
      async (action) => {
        vi.mocked(authApi.login).mockResolvedValue(other)
        vi.mocked(authApi.signup).mockResolvedValue(other)
        const auth = loggedIn()
        await auth.withdraw('password1')
        expect(auth.withdrawn).toBe(true)

        if (action === 'expire') auth.expire()
        else await auth[action](credentials)

        expect(auth.withdrawn).toBe(false)
      },
    )

    // 画面が戻ったときの確かめ直し（recheck）と、ログアウトでも、退会の印を残さない（#143）
    it('退会を送ったまま recheck() で同じ人になったら、expire() は効く', async () => {
      const auth = loggedIn()
      held()
      void auth.withdraw('password1')
      vi.mocked(authApi.fetchMe).mockResolvedValue(me)
      await auth.recheck()

      auth.expire()

      expect(auth.user).toBeNull()
      expect(auth.sessionExpired).toBe(true)
    })

    it('退会のあと、recheck() で別の人のログイン中と分かったら、「退会しました」の印は消える', async () => {
      const auth = loggedIn()
      await auth.withdraw('password1')
      vi.mocked(authApi.fetchMe).mockResolvedValue(other)

      await auth.recheck()

      expect(auth.user).toEqual(other)
      expect(auth.withdrawn).toBe(false)
    })

    it('退会のあと、recheck() が 401 なら、「退会しました」の印は残る', async () => {
      const auth = loggedIn()
      await auth.withdraw('password1')
      vi.mocked(authApi.fetchMe).mockRejectedValue(unauthenticated)

      await auth.recheck()

      expect(auth.user).toBeNull()
      expect(auth.withdrawn).toBe(true)
    })

    it('ログアウトに成功したら、「退会しました」の印は消える', async () => {
      const auth = loggedIn()
      await auth.withdraw('password1')

      await auth.logout()

      expect(auth.withdrawn).toBe(false)
    })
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
