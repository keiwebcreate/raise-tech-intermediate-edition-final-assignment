import { isAxiosError } from 'axios'

export const NETWORK_ERROR_MESSAGE = '通信に失敗しました。時間をおいて再度お試しください'

// API の失敗。画面は code で分かれ道を決め、message と fieldErrors を出す
export class ApiError extends Error {
  readonly status: number | null // 返事が届かなかったときは null
  readonly code: string
  readonly fieldErrors: Record<string, string> // 項目の名前 → 文言（1項目に1つ）

  constructor(
    status: number | null,
    code: string,
    message: string,
    fieldErrors: Record<string, string> = {},
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.fieldErrors = fieldErrors
  }
}

type ErrorBody = {
  code?: unknown
  message?: unknown
  errors?: { field: string; message: string }[]
}

export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error
  if (!isAxiosError(error) || !error.response) {
    return new ApiError(null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE)
  }

  const { status, data } = error.response
  const body = (data ?? {}) as ErrorBody
  // 中継の 502 のように、決まった形でない返事もある
  if (typeof body.code !== 'string' || typeof body.message !== 'string') {
    return new ApiError(status, 'UNKNOWN', NETWORK_ERROR_MESSAGE)
  }

  const fieldErrors: Record<string, string> = {}
  for (const { field, message } of body.errors ?? []) {
    fieldErrors[field] ??= message
  }
  // 500 台の文言は画面に出さない（detailed-design.md 2.5）。
  // 本の検索が止まっているときの 503 だけは、決まった文言なので、そのまま出す
  const hidden = status >= 500 && body.code !== 'BOOK_SEARCH_UNAVAILABLE'
  const message = hidden ? NETWORK_ERROR_MESSAGE : body.message
  return new ApiError(status, body.code, message, fieldErrors)
}
