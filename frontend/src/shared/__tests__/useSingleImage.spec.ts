import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError, NETWORK_ERROR_MESSAGE } from '@/shared/api/errors'
import { useSingleImage } from '../useSingleImage'

const uploaded = { key: 'tmp/1/new.webp', url: 'http://127.0.0.1:9091/tmp/1/new.webp' }
const OLD = 'http://127.0.0.1:9091/icons/old.webp'

// 欄で file を選んだときのイベント
function picked(size = 3, name = 'a.png') {
  const file = new File(['x'], name, { type: 'image/png' })
  Object.defineProperty(file, 'size', { value: size })
  return { target: { files: [file], value: `C:\\fakepath\\${name}` } } as unknown as Event
}

describe('画像を1枚選ぶ', () => {
  const upload = vi.fn<(file: File) => Promise<typeof uploaded>>()
  const onChange = vi.fn<() => void>()
  beforeEach(() => {
    vi.resetAllMocks()
    upload.mockResolvedValue(uploaded)
  })

  function image(current: string | null = null) {
    const single = useSingleImage({ upload, onChange })
    single.reset(current)
    return single
  }

  it('はじめは今の画像を出し、保存で送る値はない（変えない）', () => {
    const { url, key, error, uploading } = image(OLD)

    expect(url.value).toBe(OLD)
    expect(key.value).toBeUndefined()
    expect(error.value).toBe('')
    expect(uploading.value).toBe(false)
  })

  it('選んだら送り、返ってきた見本とキーを持つ。同じファイルをもう一度選べるように欄は空にする', async () => {
    const { url, key, uploading, pick } = image()
    const event = picked()

    const done = pick(event)
    expect(uploading.value).toBe(true)
    await done

    expect(upload).toHaveBeenCalledTimes(1)
    expect((event.target as HTMLInputElement).value).toBe('')
    expect(url.value).toBe(uploaded.url)
    expect(key.value).toBe(uploaded.key)
    expect(uploading.value).toBe(false)
    expect(onChange).toHaveBeenCalled()
  })

  it('5MB ちょうどは送り、超えたら送らずに断る', async () => {
    const { error, key, pick } = image()

    await pick(picked(5 * 1024 * 1024 + 1))
    expect(upload).not.toHaveBeenCalled()
    expect(error.value).toBe('画像は5MBまでです')
    expect(key.value).toBeUndefined()

    await pick(picked(5 * 1024 * 1024))
    expect(upload).toHaveBeenCalledTimes(1)
    expect(error.value).toBe('')
  })

  it.each([
    [
      '422 は欄の文言',
      new ApiError(422, 'VALIDATION_ERROR', '入力に誤りがあります', {
        file: 'JPEG・PNG・WebP の画像を選んでください',
      }),
      'JPEG・PNG・WebP の画像を選んでください',
    ],
    ['500', new ApiError(500, 'INTERNAL_ERROR', '失敗'), '画像の送信に失敗しました'],
    [
      '通信の失敗',
      new ApiError(null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE),
      '画像の送信に失敗しました',
    ],
    [
      'ほかは、サーバーの文言',
      new ApiError(401, 'UNAUTHENTICATED', 'ログインしてください'),
      'ログインしてください',
    ],
  ])('送れなかったとき（%s）', async (_name, failure, message) => {
    upload.mockRejectedValue(failure)
    const { url, key, error, uploading, pick } = image(OLD)

    await pick(picked())

    expect(error.value).toBe(message)
    expect(url.value).toBe(OLD)
    expect(key.value).toBeUndefined()
    expect(uploading.value).toBe(false)
  })

  it('もとの画像を外したら、null を送る。もとがなければ、何も送らない', async () => {
    const had = image(OLD)
    had.remove()
    expect(had.url.value).toBeNull()
    expect(had.key.value).toBeNull()

    const none = image()
    await none.pick(picked())
    none.remove()
    expect(none.url.value).toBeNull()
    expect(none.key.value).toBeUndefined()
  })

  it('何も選ばずに閉じたら、何もしない', async () => {
    const { pick } = image(OLD)

    await pick({ target: { files: [], value: '' } } as unknown as Event)

    expect(upload).not.toHaveBeenCalled()
    expect(onChange).not.toHaveBeenCalled()
  })

  it('reset のあとに届いた返事は使わない', async () => {
    let answer: (value: typeof uploaded) => void = () => {}
    upload.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    const { url, key, uploading, pick, reset } = image()

    const done = pick(picked())
    reset(OLD)
    answer(uploaded)
    await done

    expect(url.value).toBe(OLD)
    expect(key.value).toBeUndefined()
    expect(uploading.value).toBe(false)
  })

  it('選び直したら、前の返事は使わない', async () => {
    let answerFirst: (value: typeof uploaded) => void = () => {}
    upload.mockReturnValueOnce(new Promise((resolve) => (answerFirst = resolve)))
    const { key, pick } = image()

    const first = pick(picked())
    await pick(picked())
    answerFirst({ key: 'tmp/1/first.webp', url: 'http://example.test/first.webp' })
    await first

    expect(key.value).toBe(uploaded.key)
  })
})
