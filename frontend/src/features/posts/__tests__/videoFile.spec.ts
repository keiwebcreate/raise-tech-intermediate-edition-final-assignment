import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { VIDEO_MAX_BYTES, VIDEO_MAX_SECONDS, VIDEO_TYPE } from '@/features/posts/postLimits'
import {
  VIDEO_LIMIT_MESSAGE,
  VIDEO_TYPE_MESSAGE,
  videoFileError,
  videoLengthError,
} from '@/features/posts/videoFile'

// 100MB を実際に確保せず、大きさだけを差し替える
function file(size: number, type = 'video/mp4') {
  const made = new File(['x'], 'a.mp4', { type })
  Object.defineProperty(made, 'size', { value: size })
  return made
}

describe('動画の決まり', () => {
  it('種類・大きさ・長さの上限と文言', () => {
    expect(VIDEO_TYPE).toBe('video/mp4')
    expect(VIDEO_MAX_BYTES).toBe(100 * 1024 * 1024)
    expect(VIDEO_MAX_SECONDS).toBe(140)
    expect(VIDEO_TYPE_MESSAGE).toBe('MP4 の動画を選んでください')
    expect(VIDEO_LIMIT_MESSAGE).toBe('動画は100MB・2分20秒までです')
  })
})

describe('videoFileError（種類と大きさ）', () => {
  const TYPE = 'MP4 の動画を選んでください'
  const LIMIT = '動画は100MB・2分20秒までです'

  it.each<[string, number, string, string | null]>([
    ['MP4', 1000, 'video/mp4', null],
    ['1バイト', 1, 'video/mp4', null],
    ['ちょうど100MB', 100 * 1024 * 1024, 'video/mp4', null],
    ['100MB と1バイト', 100 * 1024 * 1024 + 1, 'video/mp4', LIMIT],
    ['大きさ 0', 0, 'video/mp4', TYPE],
    ['MOV', 1000, 'video/quicktime', TYPE],
    ['種類が空', 1000, '', TYPE],
    ['画像', 1000, 'image/jpeg', TYPE],
  ])('%s', (_name, size, type, expected) => {
    expect(videoFileError(file(size, type))).toBe(expected)
  })
})

describe('videoLengthError（長さ）', () => {
  let videos: HTMLVideoElement[] = []

  beforeEach(() => {
    vi.useFakeTimers()
    videos = []
    const create = document.createElement.bind(document)
    vi.spyOn(document, 'createElement').mockImplementation(
      (tag: string, options?: ElementCreationOptions) => {
        const element = create(tag, options)
        if (tag === 'video') videos.push(element as HTMLVideoElement)
        return element
      },
    )
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  // 呼んで、作られた <video> と、決まった結果（まだなら undefined）を返す
  function start() {
    const state: { result: string | null | undefined } = { result: undefined }
    const promise = videoLengthError('blob:sample').then((value: string | null) => {
      state.result = value
      return value
    })
    const video = videos[0]
    if (!video) throw new Error('<video> が作られていません')
    return { video, promise, state }
  }

  // jsdom は動画を読まないので、長さを入れて知らせを起こす
  function loaded(video: HTMLVideoElement, duration: number) {
    Object.defineProperty(video, 'duration', { value: duration, configurable: true })
    video.dispatchEvent(new Event('loadedmetadata'))
  }

  it('手元の URL を、メタデータだけ読む', async () => {
    const { video, promise } = start()

    expect(video.preload).toBe('metadata')
    expect(video.getAttribute('src')).toBe('blob:sample')

    loaded(video, 1)
    await promise
  })

  it.each<[string, number, string | null]>([
    ['2秒', 2, null],
    ['ちょうど140秒', 140, null],
    ['140.01秒', 140.01, '動画は100MB・2分20秒までです'],
    ['NaN', Number.NaN, null],
    ['Infinity', Number.POSITIVE_INFINITY, null],
    ['0', 0, null],
    ['0 より小さい', -1, null],
  ])('長さが %s', async (_name, duration, expected) => {
    const { video, promise } = start()

    loaded(video, duration)

    await expect(promise).resolves.toBe(expected)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('ブラウザが読めなければ、種類の文言', async () => {
    const { video, promise } = start()

    video.dispatchEvent(new Event('error'))

    await expect(promise).resolves.toBe('MP4 の動画を選んでください')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('10秒たっても返事がなければ null。そのあと知らせが届いても、もう読まない', async () => {
    const { video, promise, state } = start()

    await vi.advanceTimersByTimeAsync(9999)
    expect(state.result).toBeUndefined()
    await vi.advanceTimersByTimeAsync(1)
    expect(state.result).toBeNull()

    const duration = vi.fn<() => number>(() => 999)
    Object.defineProperty(video, 'duration', { get: duration, configurable: true })
    video.dispatchEvent(new Event('loadedmetadata'))
    video.dispatchEvent(new Event('error'))
    await expect(promise).resolves.toBeNull()
    expect(duration).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('読めなかったあとに長さが届いても、結果は変わらず、もう読まない', async () => {
    const { video, promise } = start()
    video.dispatchEvent(new Event('error'))

    const duration = vi.fn<() => number>(() => 999)
    Object.defineProperty(video, 'duration', { get: duration, configurable: true })
    video.dispatchEvent(new Event('loadedmetadata'))

    await expect(promise).resolves.toBe('MP4 の動画を選んでください')
    expect(duration).not.toHaveBeenCalled()
  })
})
