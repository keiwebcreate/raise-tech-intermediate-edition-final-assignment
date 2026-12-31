import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { api, identifyUser, onSessionExpired, onUserChanged } from '@/shared/api/client'

type Sent = { method: string; url: string; headers: Record<string, string>; body: unknown }
type Reply = { status: number; body?: unknown } | 'network-error'

// 送られた要求の記録と、要求ごとの返事の決め方（テストごとに差し替える）
let sent: Sent[] = []
let reply: (request: Sent) => Reply = () => ({ status: 204 })

// 本当には送らず、要求を覚えて、決めた返事を返す XMLHttpRequest の代わり
class FakeXhr {
  status = 0
  readyState = 4
  statusText = ''
  responseText = ''
  responseURL = ''
  onloadend: (() => void) | null = null
  onerror: ((event: unknown) => void) | null = null
  private request: Sent = { method: '', url: '', headers: {}, body: null }

  open(method: string, url: string) {
    this.request.method = method
    this.request.url = url
  }
  setRequestHeader(name: string, value: string) {
    this.request.headers[name.toLowerCase()] = value
  }
  getAllResponseHeaders() {
    return 'content-type: application/json'
  }
  send(body: unknown) {
    this.request.body = body
    sent.push(this.request)
    const result = reply(this.request)
    queueMicrotask(() => {
      if (result === 'network-error') {
        this.onerror?.({})
        return
      }
      this.status = result.status
      this.responseText = result.body === undefined ? '' : JSON.stringify(result.body)
      this.onloadend?.()
    })
  }
}

const ok = { status: 200, body: { ok: true } }
const unauthenticated = {
  status: 401,
  body: { code: 'UNAUTHENTICATED', message: 'ログインしてください', errors: [] },
}
const csrfInvalid = {
  status: 403,
  body: { code: 'CSRF_TOKEN_INVALID', message: '画面を読み込み直してください', errors: [] },
}
const serverError = {
  status: 500,
  body: { code: 'INTERNAL_ERROR', message: 'サーバーの中の失敗', errors: [] },
}

const urls = () => sent.map((request) => request.url)

// アクセストークンが切れていて、refresh のあとは通る状態。refresh の返事は引数で変える
function expiredAccessToken(...refreshReplies: Reply[]) {
  let loggedIn = false
  reply = (request) => {
    if (request.url === '/api/auth/refresh') {
      const result = refreshReplies.shift() ?? { status: 204 }
      if (result !== 'network-error' && result.status === 204) loggedIn = true
      return result
    }
    return loggedIn ? ok : unauthenticated
  }
}

describe('api', () => {
  const expired = vi.fn<() => void>()
  let userId: number | null

  beforeEach(() => {
    userId = null
    identifyUser(() => userId)
    sent = []
    reply = () => ({ status: 204 })
    expired.mockClear()
    onSessionExpired(expired)
    vi.stubGlobal('XMLHttpRequest', FakeXhr)
    document.cookie = 'XSRF-TOKEN=token-1'
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('Cookie の CSRF トークンを X-CSRF-Token で送る', async () => {
    await api.post('/posts', { body: 'a' })

    expect(urls()).toEqual(['/api/posts'])
    expect(sent[0]?.headers['x-csrf-token']).toBe('token-1')
  })

  describe('アカウントの切り替え', () => {
    it('ログイン中の GET には、verifyUser の指定に関係なく X-User-Id を付ける', async () => {
      userId = 7
      await api.get('/notifications', { verifyUser: true })
      await api.get('/notifications/unread_count', { verifyUser: true })
      await api.get('/posts')
      await api.get('/posts', { verifyUser: false })
      expect(sent.map((request) => request.headers['x-user-id'])).toEqual(['7', '7', '7', '7'])
    })

    it('ログインしていなければ verifyUser の GET にもヘッダーを付けない', async () => {
      await api.get('/notifications', { verifyUser: true })
      expect(sent[0]?.headers['x-user-id']).toBeUndefined()
    })

    it('verifyUser の GET は401のあとも最初の人のIDで1回だけ送り直す', async () => {
      userId = 7
      expiredAccessToken()
      await api.get('/notifications', { verifyUser: true })
      expect(urls()).toEqual(['/api/notifications', '/api/auth/refresh', '/api/notifications'])
      expect(sent.map((request) => request.headers['x-user-id'])).toEqual(['7', undefined, '7'])
    })

    it('ログイン中の読み込みと書き込みに X-User-Id を付け、logout には付けない', async () => {
      await api.post('/posts')
      userId = 1
      await api.get('/posts')
      await api.head('/posts')
      await api.patch('/users/me')
      await api.delete('/posts/1')
      await api.post('/auth/logout')

      expect(sent.map((request) => request.headers['x-user-id'])).toEqual([
        undefined,
        '1',
        '1',
        '1',
        '1',
        undefined,
      ])
    })

    it('verifyUser のない GET も、401 のあと最初の人の ID で1回だけ送り直す', async () => {
      userId = 7
      expiredAccessToken()

      await api.get('/posts')

      expect(urls()).toEqual(['/api/posts', '/api/auth/refresh', '/api/posts'])
      expect(sent.map((request) => request.headers['x-user-id'])).toEqual(['7', undefined, '7'])
    })

    it('読み込みに付けても、/auth/me と /auth/csrf には付けない', async () => {
      userId = 7

      await api.get('/auth/me')
      await api.get('/auth/csrf')
      await api.get('/posts')

      expect(sent.map((request) => request.headers['x-user-id'])).toEqual([
        undefined,
        undefined,
        '7',
      ])
    })

    it.each([ok, serverError, unauthenticated, csrfInvalid, 'network-error'] as const)(
      '別の人に切り替わったら返事を渡さず、送り直しもしない (%j)',
      async (result) => {
        userId = 1
        reply = () => {
          userId = 2
          return result
        }
        const settled = vi.fn<() => void>()

        void api.post('/posts').then(settled, settled)
        await flushPromises()

        expect(settled).not.toHaveBeenCalled()
        expect(urls()).toEqual(['/api/posts'])
        expect(expired).not.toHaveBeenCalled()
      },
    )

    it.each([ok, unauthenticated, serverError])(
      'refresh を待つ間に人が替わっても、返事を渡さず新しい人をログアウトしない (%j)',
      async (result) => {
        userId = 1
        reply = (request) => {
          if (request.url !== '/api/auth/refresh') return unauthenticated
          userId = 2
          return result
        }
        const settled = vi.fn<() => void>()

        void api.get('/posts').then(settled, settled)
        await flushPromises()

        expect(settled).not.toHaveBeenCalled()
        expect(urls()).toEqual(['/api/posts', '/api/auth/refresh'])
        expect(expired).not.toHaveBeenCalled()
      },
    )

    it('同じ人なら CSRF と refresh のあとも最初の ID で送り直す', async () => {
      userId = 1
      const replies: Reply[] = [csrfInvalid, unauthenticated, ok]
      reply = (request) =>
        request.url === '/api/auth/refresh' ? { status: 204 } : (replies.shift() ?? ok)

      await expect(api.post('/posts')).resolves.toMatchObject({ data: ok.body })

      expect(sent.map((request) => request.headers['x-user-id'])).toEqual([
        '1',
        '1',
        undefined,
        '1',
      ])
    })

    it('ログアウトを挟んでも、同じ人に戻ってから届く返事は渡す', async () => {
      userId = 1
      reply = () => {
        userId = null
        queueMicrotask(() => {
          userId = 1
        })
        return ok
      }

      await expect(api.get('/posts')).resolves.toMatchObject({ data: ok.body })
    })

    it.each(['/auth/me', '/auth/logout'])('%s は人が替わっても完了する', async (url) => {
      userId = 1
      reply = () => {
        userId = 2
        return ok
      }

      await expect(api.request({ url })).resolves.toMatchObject({ data: ok.body })
    })
  })

  // 認証の API の中で、退会の2つだけは verifyUser を付け、別の人のアカウントを消さないようにする（#122）
  describe('退会の要求', () => {
    const requests = [
      [
        '下見（GET）',
        '/api/auth/withdrawal_preview',
        () => api.get('/auth/withdrawal_preview', { verifyUser: true }),
      ],
      [
        '退会（POST）',
        '/api/auth/withdraw',
        () => api.post('/auth/withdraw', { password: 'password1' }, { verifyUser: true }),
      ],
    ] as const
    const userIds = () => sent.map((request) => request.headers['x-user-id'])
    const badGateway = { status: 502 }

    describe.each(requests)('%s', (_name, url, send) => {
      beforeEach(() => {
        userId = 7
      })

      it('ログイン中の人の X-User-Id を付ける', async () => {
        await send()

        expect(urls()).toEqual([url])
        expect(userIds()).toEqual(['7'])
      })

      it('401 は更新してから、同じ ID で1回だけ送り直す（更新の要求には付けない）', async () => {
        expiredAccessToken()

        await send()

        expect(urls()).toEqual([url, '/api/auth/refresh', url])
        expect(userIds()).toEqual(['7', undefined, '7'])
        expect(sent[2]?.body).toBe(sent[0]?.body)
      })

      it('送り直しても 401 なら、そこで止まる', async () => {
        reply = (request) =>
          request.url === '/api/auth/refresh' ? { status: 204 } : unauthenticated

        await expect(send()).rejects.toMatchObject({ status: 401 })

        expect(urls()).toEqual([url, '/api/auth/refresh', url])
        expect(userIds()).toEqual(['7', undefined, '7'])
      })

      it('CSRF の 403 と更新のあとも、同じ ID で送り直す', async () => {
        const replies: Reply[] = [csrfInvalid, unauthenticated, ok]
        reply = (request) =>
          request.url === '/api/auth/refresh' ? { status: 204 } : (replies.shift() ?? ok)

        await send()

        expect(urls()).toEqual([url, url, '/api/auth/refresh', url])
        expect(userIds()).toEqual(['7', '7', undefined, '7'])
      })

      it.each([ok, serverError, unauthenticated, csrfInvalid, 'network-error'] as const)(
        '別の人に切り替わったら返事を渡さず、送り直しもしない (%j)',
        async (result) => {
          reply = () => {
            userId = 8
            return result
          }
          const settled = vi.fn<() => void>()

          void send().then(settled, settled)
          await flushPromises()

          expect(settled).not.toHaveBeenCalled()
          expect(urls()).toEqual([url])
          expect(userIds()).toEqual(['7'])
          expect(expired).not.toHaveBeenCalled()
        },
      )

      it.each([ok, unauthenticated, serverError])(
        '更新を待つ間に人が替わっても、返事を渡さず送り直さない (%j)',
        async (result) => {
          reply = (request) => {
            if (request.url !== '/api/auth/refresh') return unauthenticated
            userId = 8
            return result
          }
          const settled = vi.fn<() => void>()

          void send().then(settled, settled)
          await flushPromises()

          expect(settled).not.toHaveBeenCalled()
          expect(urls()).toEqual([url, '/api/auth/refresh'])
          expect(userIds()).toEqual(['7', undefined])
          expect(expired).not.toHaveBeenCalled()
        },
      )

      it.each([serverError, badGateway, 'network-error'] as const)(
        '500 台と通信の失敗は、送り直さない（送るのは1回）(%j)',
        async (result) => {
          reply = () => result

          await expect(send()).rejects.toMatchObject({
            status: result === 'network-error' ? null : result.status,
          })

          expect(urls()).toEqual([url])
          expect(userIds()).toEqual(['7'])
        },
      )
    })

    it.each([
      ['get', '/auth/me'],
      ['get', '/auth/csrf'],
      ['post', '/auth/login'],
      ['post', '/auth/signup'],
      ['post', '/auth/logout'],
      ['post', '/auth/refresh'],
    ])('%s %s には今までどおり X-User-Id を付けず、人が替わっても完了する', async (method, url) => {
      userId = 7
      reply = () => {
        userId = 8
        return ok
      }

      await expect(api.request({ method, url })).resolves.toMatchObject({ data: ok.body })

      expect(userIds()).toEqual([undefined])
    })
  })

  // 別の人に切り替わった古いタブに、画面の上で知らせる（#143）
  describe('409 USER_CHANGED の知らせ', () => {
    const MESSAGE = '別のアカウントに切り替わっています。ページを読み込み直してください'
    const userChanged = {
      status: 409,
      body: { code: 'USER_CHANGED', message: MESSAGE, errors: [] },
    }
    const changed = vi.fn<(message: string) => void>()

    beforeEach(() => {
      userId = 7
      changed.mockClear()
      onUserChanged(changed)
      reply = () => userChanged
    })

    it.each([{}, { verifyUser: false }])(
      'verifyUser のない GET は、1回だけ知らせて、失敗はそのまま投げる (%j)',
      async (options) => {
        await expect(api.get('/posts', options)).rejects.toMatchObject({
          status: 409,
          code: 'USER_CHANGED',
        })

        expect(changed).toHaveBeenCalledExactlyOnceWith(MESSAGE)
      },
    )

    it('401 の更新と送り直しのあとの 409 でも、知らせるのは1回', async () => {
      const replies: Reply[] = [unauthenticated]
      reply = (request) =>
        request.url === '/api/auth/refresh' ? { status: 204 } : (replies.shift() ?? userChanged)

      await expect(api.get('/posts')).rejects.toMatchObject({ code: 'USER_CHANGED' })

      expect(urls()).toEqual(['/api/posts', '/api/auth/refresh', '/api/posts'])
      expect(changed).toHaveBeenCalledExactlyOnceWith(MESSAGE)
    })

    it('verifyUser の GET は、画面が自分で出すので知らせない', async () => {
      await expect(api.get('/notifications', { verifyUser: true })).rejects.toMatchObject({
        code: 'USER_CHANGED',
      })

      expect(changed).not.toHaveBeenCalled()
    })

    it.each(['post', 'put', 'patch', 'delete'])('書き込み（%s）では知らせない', async (method) => {
      await expect(api.request({ method, url: '/posts' })).rejects.toMatchObject({
        code: 'USER_CHANGED',
      })

      expect(changed).not.toHaveBeenCalled()
    })

    it('ほかの code の 409 では知らせない', async () => {
      reply = () => ({ status: 409, body: { code: 'OTHER', message: 'だめ', errors: [] } })

      await expect(api.get('/posts')).rejects.toMatchObject({ status: 409, code: 'OTHER' })

      expect(changed).not.toHaveBeenCalled()
    })
  })

  describe('403 CSRF_TOKEN_INVALID', () => {
    it('新しいトークンで、同じ内容を1回だけ送り直す', async () => {
      reply = () => {
        if (sent.length > 1) return ok
        document.cookie = 'XSRF-TOKEN=token-2' // 403 の返事に、新しい Cookie が付いてくる
        return csrfInvalid
      }

      const response = await api.post('/posts', { body: 'a' })

      expect(response.data).toEqual({ ok: true })
      expect(urls()).toEqual(['/api/posts', '/api/posts'])
      expect(sent[1]?.headers['x-csrf-token']).toBe('token-2')
      expect(sent[1]?.body).toBe(sent[0]?.body)
    })

    it('送り直しても 403 なら、そこで止まる', async () => {
      reply = () => csrfInvalid

      await expect(api.post('/posts')).rejects.toMatchObject({
        status: 403,
        code: 'CSRF_TOKEN_INVALID',
      })
      expect(sent).toHaveLength(2)
    })

    it('ほかの code の 403 は送り直さない', async () => {
      reply = () => ({ status: 403, body: { code: 'OTHER', message: 'だめ', errors: [] } })

      await expect(api.post('/posts')).rejects.toMatchObject({ code: 'OTHER' })
      expect(sent).toHaveLength(1)
    })
  })

  describe('401', () => {
    it('refresh してから送り直す', async () => {
      expiredAccessToken()

      const response = await api.get('/posts')

      expect(response.data).toEqual({ ok: true })
      expect(urls()).toEqual(['/api/posts', '/api/auth/refresh', '/api/posts'])
    })

    it('同時に3つ 401 になっても、refresh は1回', async () => {
      expiredAccessToken()

      await Promise.all([api.get('/a'), api.get('/b'), api.get('/c')])

      expect(urls().filter((url) => url === '/api/auth/refresh')).toHaveLength(1)
      expect(sent).toHaveLength(7)
    })

    it('GET /auth/me の 401 は refresh する', async () => {
      expiredAccessToken()

      await api.get('/auth/me')

      expect(urls()).toEqual(['/api/auth/me', '/api/auth/refresh', '/api/auth/me'])
    })

    it.each(['/auth/login', '/auth/signup', '/auth/refresh', '/auth/logout'])(
      '%s の 401 は refresh しない',
      async (url) => {
        reply = () => unauthenticated

        await expect(api.post(url)).rejects.toMatchObject({ status: 401 })
        expect(urls()).toEqual([`/api${url}`])
      },
    )

    it('送り直しても 401 なら、もう refresh しない', async () => {
      reply = (request) => (request.url === '/api/auth/refresh' ? { status: 204 } : unauthenticated)

      await expect(api.get('/posts')).rejects.toMatchObject({ status: 401 })
      expect(urls()).toEqual(['/api/posts', '/api/auth/refresh', '/api/posts'])
    })

    it('403 の送り直しのあとに 401 が来ても、refresh して送り直す', async () => {
      const replies: Reply[] = [csrfInvalid, unauthenticated]
      reply = (request) =>
        request.url === '/api/auth/refresh' ? { status: 204 } : (replies.shift() ?? ok)

      const response = await api.post('/posts')

      expect(response.data).toEqual({ ok: true })
      expect(urls()).toEqual(['/api/posts', '/api/posts', '/api/auth/refresh', '/api/posts'])
    })
  })

  describe('refresh の失敗', () => {
    it('refresh が 401 なら「期限切れ」を1回だけ知らせる', async () => {
      expiredAccessToken(unauthenticated)

      const results = await Promise.allSettled([api.get('/a'), api.get('/b')])

      expect(results.map((result) => result.status)).toEqual(['rejected', 'rejected'])
      expect(expired).toHaveBeenCalledTimes(1)
    })

    it('refresh が 500 なら、期限切れにせず、500 の失敗を返す', async () => {
      expiredAccessToken(serverError)

      await expect(api.get('/posts')).rejects.toMatchObject({ status: 500 })
      expect(expired).not.toHaveBeenCalled()
    })

    it('refresh の通信が失敗したら、期限切れにせず、通信の失敗を返す', async () => {
      expiredAccessToken('network-error')

      await expect(api.get('/posts')).rejects.toMatchObject({
        status: null,
        code: 'NETWORK_ERROR',
      })
      expect(expired).not.toHaveBeenCalled()
    })

    it('refresh が 403 なら、refresh を送り直して通る', async () => {
      expiredAccessToken(csrfInvalid)

      const response = await api.get('/posts')

      expect(response.data).toEqual({ ok: true })
      expect(urls()).toEqual(['/api/posts', '/api/auth/refresh', '/api/auth/refresh', '/api/posts'])
    })

    it('refresh が失敗したあとの 401 では、もう一度 refresh できる', async () => {
      expiredAccessToken(serverError)
      await expect(api.get('/posts')).rejects.toMatchObject({ status: 500 })

      const response = await api.get('/posts')

      expect(response.data).toEqual({ ok: true })
      expect(urls().filter((url) => url === '/api/auth/refresh')).toHaveLength(2)
    })
  })
})
