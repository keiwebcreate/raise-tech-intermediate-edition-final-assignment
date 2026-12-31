import { flushPromises } from '@vue/test-utils'
import { AxiosError } from 'axios'
import { createPinia, setActivePinia } from 'pinia'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, effectScope, type EffectScope } from 'vue'

import { useAuthStore } from '@/features/auth/authStore'
import type { Media } from '@/features/posts/postsApi'
import { useVideoAttachment } from '@/features/posts/useVideoAttachment'
import * as videoApi from '@/features/posts/videoApi'
import * as videoFile from '@/features/posts/videoFile'
import { ApiError, NETWORK_ERROR_MESSAGE } from '@/shared/api/errors'
import { me } from '../../../shared/__tests__/mountScreen'
import { deferred } from './postPlaceHelpers'

vi.mock('@/features/posts/videoApi')
vi.mock('@/features/posts/videoFile')

const TWO = '動画は1本までです'
const TYPE = 'MP4 の動画を選んでください'
const LIMIT = '動画は100MB・2分20秒までです'
const UPLOAD_URL = 'https://s3.example/put?X-Amz-Signature=secret'

const createObjectURL = vi.fn<(file: Blob) => string>()
const revokeObjectURL = vi.fn<(url: string) => void>()

const clip = (name = 'a') => new File(['movie'], `${name}.mp4`, { type: 'video/mp4' })
const saved: Media = {
  type: 'video',
  key: 'posts/2026/12/old.mp4',
  url: 'https://s3.example/posts/old.mp4',
}

const failure = (status: number | null, code = 'ERROR', fieldErrors = {}) =>
  new ApiError(status, code, NETWORK_ERROR_MESSAGE, fieldErrors)

describe('useVideoAttachment（付ける動画の状態）', () => {
  let scope: EffectScope
  let uploads = 0

  beforeAll(() => {
    // jsdom にはない
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectURL, configurable: true })
    Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjectURL, configurable: true })
  })
  afterAll(() => {
    Reflect.deleteProperty(URL, 'createObjectURL')
    Reflect.deleteProperty(URL, 'revokeObjectURL')
  })

  beforeEach(() => {
    vi.resetAllMocks()
    setActivePinia(createPinia())
    useAuthStore().user = me
    uploads = 0
    let urls = 0
    createObjectURL.mockImplementation(() => `blob:${++urls}`)
    vi.mocked(videoFile.videoFileError).mockReturnValue(null)
    vi.mocked(videoFile.videoLengthError).mockResolvedValue(null)
    vi.mocked(videoApi.requestVideoUpload).mockImplementation(() =>
      Promise.resolve({ key: `tmp/1/${++uploads}.mp4`, uploadUrl: UPLOAD_URL }),
    )
    vi.mocked(videoApi.putVideo).mockResolvedValue()
  })
  afterEach(() => scope?.stop())

  function start(initial?: Media) {
    scope = effectScope()
    return scope.run(() => {
      const state = useVideoAttachment(initial)
      // 画面と同じように computed で読む。中身を書き換えるだけでは、変わったことに気づけない
      const status = computed(() => state.video.value?.status)
      const progress = computed(() => state.video.value?.progress)
      return { ...state, status, progress }
    })!
  }

  // 送っている途中で止める。進み具合を知らせる関数と、中断の合図を取り出す
  function pendingPut() {
    const put = deferred<void>()
    const sent: { progress?: (percent: number) => void; signal?: AbortSignal } = {}
    vi.mocked(videoApi.putVideo).mockImplementation(
      (_url: string, _file: File, onProgress: (percent: number) => void, signal: AbortSignal) => {
        sent.progress = onProgress
        sent.signal = signal
        return put.promise
      },
    )
    return { put, sent }
  }

  it('はじめは何もない', () => {
    const state = start()

    expect(state.video.value).toBeNull()
    expect(state.key.value).toBeNull()
    expect(state.changed.value).toBe(false)
    expect(state.blocked.value).toBe(false)
    expect(state.error.value).toBe('')
  })

  it('checking → uploading（0 → 45）→ ready と進む', async () => {
    const length = deferred<string | null>()
    const target = deferred<{ key: string; uploadUrl: string }>()
    vi.mocked(videoFile.videoLengthError).mockReturnValue(length.promise)
    vi.mocked(videoApi.requestVideoUpload).mockReturnValue(target.promise)
    const { put, sent } = pendingPut()
    const state = start()
    const file = clip()

    const added = state.add(file)
    await flushPromises()
    expect(state.video.value).toEqual({
      url: 'blob:1',
      key: null,
      status: 'checking',
      progress: 0,
    })
    expect(state.key.value).toBeNull()
    expect(state.blocked.value).toBe(true)
    expect(state.changed.value).toBe(true)
    expect(createObjectURL).toHaveBeenCalledExactlyOnceWith(file)
    expect(videoFile.videoLengthError).toHaveBeenCalledExactlyOnceWith('blob:1')
    expect(videoApi.requestVideoUpload).not.toHaveBeenCalled()

    length.resolve(null)
    await flushPromises()
    expect(state.status.value).toBe('uploading')
    expect(state.progress.value).toBe(0)
    expect(videoApi.requestVideoUpload).toHaveBeenCalledExactlyOnceWith(file.size)

    target.resolve({ key: 'tmp/1/a.mp4', uploadUrl: UPLOAD_URL })
    await flushPromises()
    expect(videoApi.putVideo).toHaveBeenCalledExactlyOnceWith(
      UPLOAD_URL,
      file,
      expect.any(Function),
      expect.any(AbortSignal),
    )
    sent.progress?.(45)
    expect(state.progress.value).toBe(45)
    expect(state.status.value).toBe('uploading')
    expect(state.key.value).toBeNull()
    expect(state.blocked.value).toBe(true)
    // 送り先の URL は、状態に残さない
    expect(JSON.stringify(state.video.value)).not.toContain('Signature')

    put.resolve()
    await added
    expect(state.status.value).toBe('ready')
    expect(state.key.value).toBe('tmp/1/a.mp4')
    expect(state.blocked.value).toBe(false)
    expect(state.changed.value).toBe(true)
    expect(revokeObjectURL).not.toHaveBeenCalled()
  })

  it('種類や大きさで断るときは、文言だけを入れる', async () => {
    vi.mocked(videoFile.videoFileError).mockReturnValue(TYPE)
    const state = start()

    await state.add(clip())

    expect(state.error.value).toBe(TYPE)
    expect(state.video.value).toBeNull()
    expect(createObjectURL).not.toHaveBeenCalled()
    expect(videoFile.videoLengthError).not.toHaveBeenCalled()
    expect(videoApi.requestVideoUpload).not.toHaveBeenCalled()
  })

  it('長さで断るときは、見本を外して文言を入れる', async () => {
    vi.mocked(videoFile.videoLengthError).mockResolvedValue(LIMIT)
    const state = start()

    await state.add(clip())

    expect(state.error.value).toBe(LIMIT)
    expect(state.video.value).toBeNull()
    expect(state.blocked.value).toBe(false)
    expect(state.changed.value).toBe(false)
    expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:1')
    expect(videoApi.requestVideoUpload).not.toHaveBeenCalled()
  })

  describe('送り先をもらえないとき', () => {
    it('422 は、見本を外して大きさの理由を出す', async () => {
      vi.mocked(videoApi.requestVideoUpload).mockRejectedValue(
        failure(422, 'VALIDATION_ERROR', { size: LIMIT }),
      )
      const state = start()

      await state.add(clip())

      expect(state.video.value).toBeNull()
      expect(state.error.value).toBe(LIMIT)
      expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:1')
      expect(videoApi.putVideo).not.toHaveBeenCalled()
    })

    it.each([null, 500, 503])('返事なし・500台は「もう一度送る」（status=%s）', async (status) => {
      vi.mocked(videoApi.requestVideoUpload).mockRejectedValue(failure(status))
      const state = start()

      await state.add(clip())

      expect(state.status.value).toBe('failed')
      expect(state.video.value?.url).toBe('blob:1')
      expect(state.key.value).toBeNull()
      expect(state.blocked.value).toBe(true)
      expect(state.changed.value).toBe(true)
      expect(state.error.value).toBe('')
      expect(revokeObjectURL).not.toHaveBeenCalled()
      expect(videoApi.putVideo).not.toHaveBeenCalled()
      expect(videoApi.requestVideoUpload).toHaveBeenCalledTimes(1) // 自動では送り直さない
    })

    it.each([
      [409, 'USER_CHANGED', '別のアカウントに切り替わっています。ページを読み込み直してください'],
      [401, 'UNAUTHENTICATED', 'ログインしてください'],
    ])('そのほか（%i %s）は、見本を外してサーバーの文を出す', async (status, code, message) => {
      vi.mocked(videoApi.requestVideoUpload).mockRejectedValue(new ApiError(status, code, message))
      const state = start()

      await state.add(clip())

      expect(state.video.value).toBeNull()
      expect(state.error.value).toBe(message)
      expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:1')
    })
  })

  it.each<[string, () => unknown]>([
    ['403（S3 の XML の返事）', () => new AxiosError('forbidden', 'ERR_BAD_REQUEST')],
    ['422', () => failure(422, 'VALIDATION_ERROR', { size: LIMIT })],
    ['409', () => failure(409, 'USER_CHANGED')],
    ['通信の失敗', () => failure(null)],
    ['そのほかの例外', () => new Error('CORS')],
  ])('S3 への送信の失敗は、どれも「もう一度送る」（%s）', async (_name, error) => {
    vi.mocked(videoApi.putVideo).mockRejectedValue(error())
    const state = start()

    await state.add(clip())

    expect(state.status.value).toBe('failed')
    expect(state.video.value?.url).toBe('blob:1')
    expect(state.key.value).toBeNull()
    expect(state.blocked.value).toBe(true)
    expect(state.error.value).toBe('')
    expect(videoApi.putVideo).toHaveBeenCalledTimes(1)
  })

  describe('もう一度送る', () => {
    async function failed() {
      vi.mocked(videoApi.putVideo).mockImplementationOnce(
        (_url: string, _file: File, onProgress: (percent: number) => void) => {
          onProgress(45)
          return Promise.reject(new Error('cut'))
        },
      )
      const state = start()
      const file = clip()
      await state.add(file)
      expect(state.status.value).toBe('failed')
      return { state, file }
    }

    it('送り先をもらい直して 0% から送り、新しいキーになる。長さは見直さない', async () => {
      const { state, file } = await failed()
      const { put } = pendingPut()

      const retried = state.retry()
      await flushPromises()

      expect(state.status.value).toBe('uploading')
      expect(state.progress.value).toBe(0)
      expect(videoApi.requestVideoUpload).toHaveBeenCalledTimes(2)
      expect(vi.mocked(videoApi.putVideo).mock.calls.at(-1)?.[1]).toBe(file)
      put.resolve()
      await retried
      expect(state.status.value).toBe('ready')
      expect(state.key.value).toBe('tmp/1/2.mp4')
      expect(videoFile.videoLengthError).toHaveBeenCalledTimes(1)
    })

    it('また失敗したら、同じように扱う', async () => {
      const { state } = await failed()
      vi.mocked(videoApi.requestVideoUpload).mockRejectedValueOnce(failure(500))
      await state.retry()
      expect(state.status.value).toBe('failed')

      vi.mocked(videoApi.requestVideoUpload).mockRejectedValueOnce(
        failure(422, 'VALIDATION_ERROR', { size: LIMIT }),
      )
      await state.retry()
      expect(state.video.value).toBeNull()
      expect(state.error.value).toBe(LIMIT)
      expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:1')
    })

    it('failed でなければ何もしない', async () => {
      const state = start()
      await state.retry()
      expect(videoApi.requestVideoUpload).not.toHaveBeenCalled()

      const { put } = pendingPut()
      const added = state.add(clip())
      await flushPromises()
      await state.retry()
      put.resolve()
      await added
      await state.retry()
      state.reject()
      await state.retry()

      expect(videoApi.requestVideoUpload).toHaveBeenCalledTimes(1)
      expect(state.status.value).toBe('rejected')
    })
  })

  describe('2本目と、断られた動画', () => {
    it.each(['checking', 'uploading', 'failed', 'ready'])(
      '%s の動画があれば、2本目は断り、1本目はそのまま',
      async (status) => {
        if (status === 'checking') {
          vi.mocked(videoFile.videoLengthError).mockReturnValue(new Promise(() => {}))
        }
        if (status === 'uploading') pendingPut()
        if (status === 'failed') vi.mocked(videoApi.putVideo).mockRejectedValue(new Error('cut'))
        const state = start()
        void state.add(clip('first'))
        await flushPromises()
        const before = state.video.value
        expect(before?.status).toBe(status)

        await state.add(clip('second'))

        expect(state.error.value).toBe(TWO)
        expect(state.video.value).toEqual(before)
        expect(createObjectURL).toHaveBeenCalledTimes(1)
        expect(revokeObjectURL).not.toHaveBeenCalled()
      },
    )

    async function rejected() {
      const state = start()
      await state.add(clip('first'))
      state.reject()
      return state
    }

    it('reject すると、見本は残り、投稿できない', async () => {
      const state = await rejected()

      expect(state.status.value).toBe('rejected')
      expect(state.video.value?.url).toBe('blob:1')
      expect(state.key.value).toBeNull()
      expect(state.blocked.value).toBe(true)
      expect(state.changed.value).toBe(true)
    })

    it('rejected なら、選び直したものと入れ替わる', async () => {
      const state = await rejected()

      await state.add(clip('second'))

      expect(state.status.value).toBe('ready')
      expect(state.video.value?.url).toBe('blob:2')
      expect(state.key.value).toBe('tmp/1/2.mp4')
      expect(state.error.value).toBe('')
      expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:1')
    })

    it('rejected のときに種類の違うファイルを選んでも、見本は残る', async () => {
      const state = await rejected()
      vi.mocked(videoFile.videoFileError).mockReturnValue(TYPE)

      await state.add(clip('text'))

      expect(state.error.value).toBe(TYPE)
      expect(state.status.value).toBe('rejected')
      expect(state.video.value?.url).toBe('blob:1')
      expect(revokeObjectURL).not.toHaveBeenCalled()
    })
  })

  it('remove は見本を外し、URL を1回だけ片付ける。clearError は文言を消す', async () => {
    const state = start()
    await state.add(clip())

    state.remove()
    state.remove()

    expect(state.video.value).toBeNull()
    expect(state.blocked.value).toBe(false)
    expect(state.changed.value).toBe(false)
    scope.stop()
    expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:1')

    const other = start()
    vi.mocked(videoFile.videoFileError).mockReturnValue(TYPE)
    await other.add(clip())
    expect(other.error.value).toBe(TYPE)
    other.clearError()
    expect(other.error.value).toBe('')
  })

  it('reset は空にする', async () => {
    const state = start()
    await state.add(clip())

    state.reset()

    expect(state.video.value).toBeNull()
    expect(state.key.value).toBeNull()
    expect(state.changed.value).toBe(false)
    expect(state.error.value).toBe('')
    expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:1')
  })

  // 入力欄が消えたあとに、ファイルの選択が届くことがある（#143）
  it('部品がなくなったあとの retry と add は、送り先を求めず、見本も作らない', async () => {
    vi.mocked(videoApi.putVideo).mockRejectedValueOnce(new Error('cut'))
    const state = start()
    await state.add(clip('first'))
    expect(state.status.value).toBe('failed')
    scope.stop()
    vi.mocked(videoApi.requestVideoUpload).mockClear()
    createObjectURL.mockClear()

    await state.retry()
    await state.add(clip('second'))

    expect(createObjectURL).not.toHaveBeenCalled()
    expect(videoApi.requestVideoUpload).not.toHaveBeenCalled()
    expect(state.video.value).toBeNull()
  })

  it('人が替わると、送り終えた動画も空にする', async () => {
    const state = start()
    await state.add(clip())

    useAuthStore().user = { ...me, id: 2 }

    expect(state.video.value).toBeNull()
    expect(state.key.value).toBeNull()
    expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:1')
  })

  it('同じ人の情報が入れ替わっただけなら、止めない', async () => {
    const { put, sent } = pendingPut()
    const state = start()
    const added = state.add(clip())
    await flushPromises()

    useAuthStore().user = { ...me, displayName: 'たろう2' }
    put.resolve()
    await added

    expect(sent.signal?.aborted).toBe(false)
    expect(state.status.value).toBe('ready')
  })

  describe('中断', () => {
    const triggers: Record<string, (state: ReturnType<typeof start>) => void> = {
      remove: (state) => state.remove(),
      reset: (state) => state.reset(),
      部品がなくなる: () => scope.stop(),
      人が替わる: () => (useAuthStore().user = { ...me, id: 2 }),
      ログアウト: () => (useAuthStore().user = null),
    }
    const cases = Object.keys(triggers).flatMap((trigger) =>
      (['成功', '失敗'] as const).map((outcome) => [trigger, outcome] as const),
    )

    it.each(cases)('長さの確認中に %s → 遅れた%sは何も変えない', async (trigger, outcome) => {
      const length = deferred<string | null>()
      vi.mocked(videoFile.videoLengthError).mockReturnValue(length.promise)
      const state = start()
      const added = state.add(clip())
      await flushPromises()
      expect(state.status.value).toBe('checking')

      triggers[trigger]!(state)
      const after = state.video.value
      // 部品がなくなったあとの見本は問わない。ほかは、すぐ空になる
      expect(trigger === '部品がなくなる' || after === null).toBe(true)
      // videoLengthError は例外を投げないので、「失敗」は長さで断る返事
      length.resolve(outcome === '成功' ? null : LIMIT)
      await added

      expect(state.video.value).toEqual(after)
      expect(state.error.value).toBe('')
      expect(videoApi.requestVideoUpload).not.toHaveBeenCalled()
      expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:1')
    })

    it.each(cases)('送り先を待つ間に %s → 遅れた%sは何も変えない', async (trigger, outcome) => {
      const target = deferred<{ key: string; uploadUrl: string }>()
      vi.mocked(videoApi.requestVideoUpload).mockReturnValue(target.promise)
      const state = start()
      const added = state.add(clip())
      await flushPromises()
      expect(videoApi.requestVideoUpload).toHaveBeenCalledTimes(1)

      triggers[trigger]!(state)
      const after = state.video.value
      // 部品がなくなったあとの見本は問わない。ほかは、すぐ空になる
      expect(trigger === '部品がなくなる' || after === null).toBe(true)
      if (outcome === '成功') target.resolve({ key: 'tmp/1/a.mp4', uploadUrl: UPLOAD_URL })
      else target.reject(failure(409, 'USER_CHANGED'))
      await added

      expect(state.video.value).toEqual(after)
      expect(state.error.value).toBe('')
      expect(videoApi.putVideo).not.toHaveBeenCalled()
      expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:1')
    })

    it.each(cases)('送信中に %s → 中断し、遅れた%sと進み具合は捨てる', async (trigger, outcome) => {
      const { put, sent } = pendingPut()
      const state = start()
      const added = state.add(clip())
      await flushPromises()
      expect(sent.signal?.aborted).toBe(false)

      triggers[trigger]!(state)
      expect(sent.signal?.aborted).toBe(true)
      const after = state.video.value && { ...state.video.value }
      // 部品がなくなったあとの見本は問わない。ほかは、すぐ空になる
      expect(trigger === '部品がなくなる' || after === null).toBe(true)
      sent.progress?.(80)
      if (outcome === '成功') put.resolve()
      else put.reject(new Error('canceled'))
      await added

      expect(state.video.value).toEqual(after)
      expect(state.error.value).toBe('')
      expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:1')
    })

    it('外して選び直したあと、前の遅れた返事と進み具合は、新しい見本を変えない', async () => {
      const first = pendingPut()
      const state = start()
      const added = state.add(clip('first'))
      await flushPromises()
      state.remove()
      const second = pendingPut()
      const next = state.add(clip('second'))
      await flushPromises()

      first.sent.progress?.(90)
      first.put.resolve()
      await added

      expect(state.video.value).toEqual({
        url: 'blob:2',
        key: null,
        status: 'uploading',
        progress: 0,
      })
      second.put.resolve()
      await next
      expect(state.key.value).toBe('tmp/1/2.mp4')
    })

    it('もう一度送っている間に外しても、中断する', async () => {
      vi.mocked(videoApi.putVideo).mockRejectedValueOnce(new Error('cut'))
      const state = start()
      await state.add(clip())
      const { put, sent } = pendingPut()
      const retried = state.retry()
      await flushPromises()

      state.remove()
      put.resolve()
      await retried

      expect(sent.signal?.aborted).toBe(true)
      expect(state.video.value).toBeNull()
    })
  })

  describe('編集（はじめから付いている動画）', () => {
    it('はじめは ready で、変わっていない', () => {
      const state = start(saved)

      expect(state.video.value).toMatchObject({ url: saved.url, key: saved.key, status: 'ready' })
      expect(state.key.value).toBe(saved.key)
      expect(state.changed.value).toBe(false)
      expect(state.blocked.value).toBe(false)
    })

    it.each<[string, (state: ReturnType<typeof start>) => void]>([
      ['remove', (state) => state.remove()],
      ['reset', (state) => state.reset()],
      ['部品がなくなる', () => scope.stop()],
      ['人が替わる', () => (useAuthStore().user = { ...me, id: 2 })],
    ])('%s でも、blob でない URL は片付けない', (_name, trigger) => {
      const state = start(saved)

      trigger(state)

      expect(revokeObjectURL).not.toHaveBeenCalled()
    })

    it('外すと変わったことになる', () => {
      const state = start(saved)

      state.remove()

      expect(state.changed.value).toBe(true)
      expect(state.key.value).toBeNull()
      expect(state.blocked.value).toBe(false)
    })

    it('外して別の動画を付けると、新しいキーになる', async () => {
      const state = start(saved)
      state.remove()

      await state.add(clip())

      expect(state.key.value).toBe('tmp/1/1.mp4')
      expect(state.changed.value).toBe(true)
    })
  })
})
