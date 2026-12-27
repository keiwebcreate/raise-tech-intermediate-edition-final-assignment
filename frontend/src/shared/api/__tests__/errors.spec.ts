import { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios'
import { describe, expect, it } from 'vitest'

import { ApiError, NETWORK_ERROR_MESSAGE, toApiError } from '@/shared/api/errors'

// サーバーから返事が来て失敗したときに、axios が投げる形
function responseError(status: number, data: unknown) {
  const config = {} as InternalAxiosRequestConfig
  const response = { status, data, statusText: '', headers: {}, config } as AxiosResponse
  return new AxiosError('failed', 'ERR_BAD_RESPONSE', config, {}, response)
}

describe('toApiError', () => {
  it('サーバーの code と文言と、項目ごとの文言を持つ', () => {
    const error = toApiError(
      responseError(422, {
        code: 'VALIDATION_ERROR',
        message: '入力内容を確認してください',
        errors: [
          { field: 'email', message: 'このメールアドレスは登録済みです' },
          { field: 'username', message: 'このユーザー名は使われています' },
          { field: 'email', message: '2つ目は使わない' },
        ],
      }),
    )

    expect(error).toBeInstanceOf(ApiError)
    expect(error.status).toBe(422)
    expect(error.code).toBe('VALIDATION_ERROR')
    expect(error.message).toBe('入力内容を確認してください')
    expect(error.fieldErrors).toEqual({
      email: 'このメールアドレスは登録済みです',
      username: 'このユーザー名は使われています',
    })
  })

  it('500 はサーバーの文言を使わず、通信の失敗の文言にする', () => {
    const error = toApiError(
      responseError(500, { code: 'INTERNAL_ERROR', message: 'サーバーの中の失敗', errors: [] }),
    )

    expect(error.status).toBe(500)
    expect(error.code).toBe('INTERNAL_ERROR')
    expect(error.message).toBe(NETWORK_ERROR_MESSAGE)
  })

  it('本の検索が止まっているとき（503）は、サーバーの文言を通す', () => {
    const message = '今は本を探せません。時間をおいて再度お試しください'
    const error = toApiError(
      responseError(503, { code: 'BOOK_SEARCH_UNAVAILABLE', message, errors: [] }),
    )

    expect(error.message).toBe(message)
  })

  it('返事が届かないときは、status がなく、通信の失敗の文言', () => {
    const error = toApiError(new AxiosError('Network Error', 'ERR_NETWORK'))

    expect(error.status).toBeNull()
    expect(error.code).toBe('NETWORK_ERROR')
    expect(error.message).toBe('通信に失敗しました。時間をおいて再度お試しください')
  })

  it.each([['<html>Bad Gateway</html>'], [''], [null]])(
    '決まった形でない返事（%j）でも落ちない',
    (data) => {
      const error = toApiError(responseError(502, data))

      expect(error.status).toBe(502)
      expect(error.code).toBe('UNKNOWN')
      expect(error.message).toBe(NETWORK_ERROR_MESSAGE)
      expect(error.fieldErrors).toEqual({})
    },
  )

  it('ApiError はそのまま返す', () => {
    const error = new ApiError(401, 'UNAUTHENTICATED', 'ログインしてください')

    expect(toApiError(error)).toBe(error)
  })
})
