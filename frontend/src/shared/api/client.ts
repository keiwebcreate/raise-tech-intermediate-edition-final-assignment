import axios, { isAxiosError } from 'axios'

import { withAuthLock } from './authLock'
import { toApiError } from './errors'

declare module 'axios' {
  interface AxiosRequestConfig {
    // やり直しの印。403 と 401 は続けて起きることがあるので、別々に持つ
    retriedAfterCsrf?: boolean
    retriedAfterRefresh?: boolean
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

let sessionExpiredHandler: () => void = () => {}

// refresh もできなかったとき（ログインの期限切れ）に呼ぶ処理を登録する
export function onSessionExpired(handler: () => void) {
  sessionExpiredHandler = handler
}

// 同時にいくつも 401 になっても、refresh は1本にまとめる
let refreshing: Promise<void> | null = null

function refreshSession(): Promise<void> {
  refreshing ??= withAuthLock(() => api.post('/auth/refresh'))
    .then(() => {})
    .catch((error: unknown) => {
      // 通信の失敗や 500 では、ログアウトの扱いにしない
      if (toApiError(error).status === 401) sessionExpiredHandler()
      throw error
    })
    .finally(() => {
      refreshing = null
    })
  return refreshing
}

api.interceptors.response.use(undefined, async (error: unknown) => {
  if (!isAxiosError(error) || !error.config || !error.response) throw toApiError(error)
  const { config, response } = error

  const csrfRejected = response.status === 403 && response.data?.code === 'CSRF_TOKEN_INVALID'
  if (csrfRejected && !config.retriedAfterCsrf) {
    config.retriedAfterCsrf = true
    return api.request(config) // 403 の返事に付いた新しいトークンで、送り直される
  }

  const canRefresh = !NO_REFRESH_URLS.includes(config.url ?? '')
  if (response.status === 401 && canRefresh && !config.retriedAfterRefresh) {
    config.retriedAfterRefresh = true
    try {
      await refreshSession()
    } catch (refreshError) {
      // refresh が 401 なら元の失敗を、通信の失敗や 500 ならその失敗を返す
      const failure = toApiError(refreshError)
      throw failure.status === 401 ? toApiError(error) : failure
    }
    return api.request(config)
  }

  throw toApiError(error)
})
