import axios, { isAxiosError, type AxiosRequestConfig } from 'axios'

import { withAuthLock } from './authLock'
import { toApiError } from './errors'

declare module 'axios' {
  interface AxiosRequestConfig {
    // やり直しの印。403 と 401 は続けて起きることがあるので、別々に持つ
    retriedAfterCsrf?: boolean
    retriedAfterRefresh?: boolean
    sentBy?: number | null // 送り直すときも、最初に送った利用者の ID
    // 認証の API（/auth/）にも X-User-Id を付ける（退会の2つ）。読み込みでは、別の人に切り替わって
    // 断られたときの表示を、その画面が自分で出す（onUserChanged には知らせない）
    verifyUser?: boolean
  }
}

// API を呼ぶ共通の道具。画面からの呼び出しは、必ずこれを通す。失敗は ApiError で返る
export const api = axios.create({
  baseURL: '/api', // 画面と API は同じオリジン。URL の頭に /api を付ける
  xsrfCookieName: 'XSRF-TOKEN', // サーバーが渡す CSRF トークンの Cookie の名前
  xsrfHeaderName: 'X-CSRF-Token', // Cookie の値を、このヘッダーに入れて送る（Rails が確かめる）
})

// この URL の 401 では refresh しない（detailed-design.md 4.3）
const NO_REFRESH_URLS = ['/auth/login', '/auth/signup', '/auth/refresh', '/auth/logout']

let getUserId: () => number | null = () => null

export function identifyUser(getId: () => number | null) {
  getUserId = getId
}

api.interceptors.request.use(
  (config) => {
    // 認証の API は、ログイン中の利用者が変わっても完了させる（verifyUser を付けた退会だけは別）。
    // ほかの API は、読み込みも書き込みも、別の人に切り替わっていたらサーバーに断ってもらう
    if (config.url?.startsWith('/auth/') && !config.verifyUser) return config
    if (config.sentBy === undefined) config.sentBy = getUserId()

    if (config.sentBy !== null) {
      config.headers.set('X-User-Id', String(config.sentBy))
    }
    return config
  },
  undefined,
  { synchronous: true },
)

function isStale(config: AxiosRequestConfig): boolean {
  return config.sentBy !== undefined && config.sentBy !== getUserId()
}

function discardResponse(): Promise<never> {
  // 画面には成功も失敗も知らせない。finally も動かないため、画面の外の送信中の状態は
  // アカウントが変わったときにストア側で消す（いいね・フォローの toggleStates と同じ）
  return new Promise(() => {})
}

let sessionExpiredHandler: () => void = () => {}

// refresh もできなかったとき（ログインの期限切れ）に呼ぶ処理を登録する
export function onSessionExpired(handler: () => void) {
  sessionExpiredHandler = handler
}

let userChangedHandler: (message: string) => void = () => {}

// 読み込みが「別の人に切り替わっています」で断られたときに呼ぶ処理を登録する
export function onUserChanged(handler: (message: string) => void) {
  userChangedHandler = handler
}

// 同じ利用者の要求が同時に 401 になったら、refresh は1本にまとめる
const refreshes = new Map<number | null, Promise<void>>()

function refreshSession(): Promise<void> {
  const userId = getUserId()
  const inProgress = refreshes.get(userId)
  if (inProgress) return inProgress

  const refresh = withAuthLock(async () => {
    // タブ間の順番待ちの間に利用者が変わっていたら、更新を送らない
    if (userId === getUserId()) await api.post('/auth/refresh')
  })
    .catch((error: unknown) => {
      // 通信の失敗や 500 では、ログアウトの扱いにしない
      if (userId === getUserId() && toApiError(error).status === 401) sessionExpiredHandler()
      throw error
    })
    .finally(() => {
      refreshes.delete(userId)
    })

  refreshes.set(userId, refresh)
  return refresh
}

api.interceptors.response.use(
  (response) => (isStale(response.config) ? discardResponse() : response),
  async (error: unknown) => {
    if (!isAxiosError(error) || !error.config) throw toApiError(error)
    const { config, response } = error
    if (isStale(config)) return discardResponse()
    if (!response) throw toApiError(error)

    const csrfRejected = response.status === 403 && response.data?.code === 'CSRF_TOKEN_INVALID'
    if (csrfRejected && !config.retriedAfterCsrf) {
      config.retriedAfterCsrf = true
      return api.request(config) // 403 の返事に付いた新しいトークンで、送り直される
    }

    const canRefresh = !NO_REFRESH_URLS.includes(config.url ?? '')
    if (response.status === 401 && canRefresh && !config.retriedAfterRefresh) {
      config.retriedAfterRefresh = true
      const refreshFailure = await refreshSession().then(() => null, toApiError)
      // 待つ間に人が替わっていたら、送り直す前にやめる（前の人の書き込みを送らない）
      if (isStale(config)) return discardResponse()
      if (!refreshFailure) return api.request(config)
      // refresh が 401 なら元の失敗を、通信の失敗や 500 ならその失敗を返す
      throw refreshFailure.status === 401 ? toApiError(error) : refreshFailure
    }

    const failure = toApiError(error)
    // 書き込みと verifyUser の読み込みの失敗は、画面が自分で出す
    const userChanged = failure.status === 409 && failure.code === 'USER_CHANGED'
    if (userChanged && config.method === 'get' && !config.verifyUser) {
      userChangedHandler(failure.message)
    }
    throw failure
  },
)
