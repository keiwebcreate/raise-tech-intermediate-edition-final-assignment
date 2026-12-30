import axios, { AxiosError, type AxiosAdapter, type InternalAxiosRequestConfig } from 'axios'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { api, identifyUser } from '@/shared/api/client'
import { ApiError } from '@/shared/api/errors'

// putVideo は自分の axios を作るので、作られる前に、既定の adapter（通信の部分）を差し替えておく。
// 共通の api にも同じものを入れて、api で送る形に変わっても同じように調べられるようにする
const originalDefault = axios.defaults.adapter
const originalApi = api.defaults.adapter
let handler: AxiosAdapter
let sent: InternalAxiosRequestConfig[] = []
const delegate: AxiosAdapter = (config) => {
  sent.push(config)
  return handler(config)
}
axios.defaults.adapter = delegate

const { putVideo, requestVideoUpload } = await import('@/features/posts/videoApi')

const UPLOAD_URL = 'http://127.0.0.1:9091/hontomo/tmp/1/a.mp4?X-Amz-Signature=abc&X-Amz-Expires=900'

const respond = (config: InternalAxiosRequestConfig, data: unknown = '', status = 200) =>
  Promise.resolve({ data, status, statusText: 'OK', headers: {}, config })

const clip = (type = 'video/mp4') => new File(['movie'], 'a.mp4', { type })

beforeEach(() => {
  sent = []
  handler = (config) => respond(config)
  api.defaults.adapter = delegate
  identifyUser(() => 7)
  document.cookie = 'XSRF-TOKEN=secret-token; path=/'
})
afterEach(() => {
  api.defaults.adapter = originalApi
  identifyUser(() => null)
  document.cookie = 'XSRF-TOKEN=; path=/; max-age=0'
  vi.unstubAllGlobals()
})
afterAll(() => {
  axios.defaults.adapter = originalDefault
})

describe('requestVideoUpload', () => {
  it('共通の api で /media/videos に大きさを送り、キーと送り先をもらう', async () => {
    const reply = { key: 'tmp/1/a.mp4', uploadUrl: UPLOAD_URL }
    handler = (config) => respond(config, reply, 201)

    await expect(requestVideoUpload(1234)).resolves.toEqual(reply)

    expect(sent).toHaveLength(1)
    const config = sent[0]!
    expect(config.method).toBe('post')
    expect(api.getUri(config)).toBe('/api/media/videos')
    expect(JSON.parse(config.data as string)).toEqual({ size: 1234 })
    expect(config.headers.get('X-User-Id')).toBe('7')
  })

  it('断られたら ApiError で返す', async () => {
    handler = (config) =>
      Promise.reject(
        new AxiosError('failed', 'ERR_BAD_REQUEST', config, undefined, {
          status: 422,
          statusText: 'Unprocessable',
          headers: {},
          config,
          data: {
            code: 'VALIDATION_ERROR',
            message: '入力内容を確認してください',
            errors: [{ field: 'size', message: '動画は100MB・2分20秒までです' }],
          },
        }),
      )

    const failure = await requestVideoUpload(1).catch((error: unknown) => error)

    expect(failure).toBeInstanceOf(ApiError)
    expect((failure as ApiError).fieldErrors.size).toBe('動画は100MB・2分20秒までです')
  })
})

describe('putVideo（送る設定）', () => {
  const signal = () => new AbortController().signal

  it.each(['video/mp4', ''])(
    '送り先の URL へそのまま PUT し、Content-Type は video/mp4（file.type=%j）',
    async (type) => {
      const file = clip(type)

      await putVideo(UPLOAD_URL, file, () => {}, signal())

      expect(sent).toHaveLength(1)
      const config = sent[0]!
      expect(config.method).toBe('put')
      expect(config.url).toBe(UPLOAD_URL)
      expect(config.data).toBe(file)
      expect(config.headers.get('Content-Type')).toBe('video/mp4')
    },
  )

  it('Cookie・CSRF・利用者の ID を付けない', async () => {
    await putVideo(UPLOAD_URL, clip(), () => {}, signal())

    const config = sent[0]!
    for (const name of ['X-CSRF-Token', 'X-XSRF-TOKEN', 'X-User-Id']) {
      expect(config.headers.has(name)).toBe(false)
    }
    expect(config.withCredentials).not.toBe(true)
    expect(config.withXSRFToken).toBe(false)
  })

  it('signal を渡す', async () => {
    const controller = new AbortController()

    await putVideo(UPLOAD_URL, clip(), () => {}, controller.signal)

    expect(sent[0]!.signal).toBe(controller.signal)
  })

  it('進み具合は、切り捨てた 0〜100 の整数。total がなければ知らせない', async () => {
    const onProgress = vi.fn<(percent: number) => void>()
    handler = (config) => {
      const progress = (loaded: number, total?: number) =>
        config.onUploadProgress?.({ loaded, total, bytes: loaded, lengthComputable: !!total })
      progress(0, 3)
      progress(2, 3)
      progress(5)
      progress(3, 3)
      return respond(config)
    }

    await putVideo(UPLOAD_URL, clip(), onProgress, signal())

    expect(onProgress.mock.calls).toEqual([[0], [66], [100]])
  })

  it.each([403, null])('失敗は投げる（status=%s）', async (status) => {
    handler = (config) =>
      Promise.reject(
        new AxiosError(
          'failed',
          'ERR_NETWORK',
          config,
          undefined,
          status === null
            ? undefined
            : { status, statusText: 'NG', headers: {}, config, data: '<Error/>' },
        ),
      )

    await expect(putVideo(UPLOAD_URL, clip(), () => {}, signal())).rejects.toBeDefined()
  })
})

// axios が XSRF のヘッダーを足すのは adapter の中なので、本物の xhr adapter を通して、
// ブラウザに実際に渡るヘッダーを見る
describe('putVideo（ブラウザに渡る形）', () => {
  let requests: FakeXhr[] = []

  class FakeXhr {
    method = ''
    url = ''
    headers: Record<string, string> = {}
    body: unknown
    withCredentials = false
    status = 200
    statusText = 'OK'
    responseText = ''
    readyState = 4
    timeout = 0
    onloadend: (() => void) | null = null
    onabort: (() => void) | null = null
    onerror: (() => void) | null = null
    ontimeout: (() => void) | null = null
    upload = { addEventListener() {}, removeEventListener() {} }
    open(method: string, url: string) {
      this.method = method
      this.url = url
    }
    setRequestHeader(name: string, value: string) {
      this.headers[name.toLowerCase()] = value
    }
    getAllResponseHeaders() {
      return ''
    }
    addEventListener() {}
    removeEventListener() {}
    abort() {}
    send(body: unknown) {
      this.body = body
      requests.push(this)
      queueMicrotask(() => this.onloadend?.())
    }
  }

  beforeEach(() => {
    requests = []
    handler = axios.getAdapter('xhr')
    vi.stubGlobal('XMLHttpRequest', FakeXhr)
  })

  // 同じオリジンの送り先は、axios の初めの設定では XSRF のヘッダーが付く場所
  it.each([
    ['S3（別のオリジン）', () => UPLOAD_URL],
    ['同じオリジン', () => `${window.location.origin}/upload/a.mp4`],
  ])('%sでも、付けるヘッダーは Content-Type だけ', async (_name, url) => {
    const file = clip()

    await putVideo(url(), file, () => {}, new AbortController().signal)

    expect(requests).toHaveLength(1)
    const request = requests[0]!
    expect(request.method).toBe('PUT')
    expect(request.url).toBe(url())
    expect(request.body).toBe(file)
    expect(request.headers['content-type']).toBe('video/mp4')
    // Accept は axios がいつも足すもの。ほかはない
    expect(Object.keys(request.headers).filter((name) => name !== 'accept')).toEqual([
      'content-type',
    ])
    expect(request.withCredentials).toBe(false)
  })
})
