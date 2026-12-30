import { VIDEO_MAX_BYTES, VIDEO_MAX_SECONDS, VIDEO_TYPE } from './postLimits'

// 動画を送る前に、画面で確かめること（post.md 3章・5章）。本当の守りはサーバー。
// API は呼ばない（テストで videoApi.ts を差し替えるので、ファイルを分けてある）

export const VIDEO_TYPE_MESSAGE = 'MP4 の動画を選んでください'
export const VIDEO_LIMIT_MESSAGE = '動画は100MB・2分20秒までです'

// 長さの返事を待つ時間。一部のスマホは、再生するまで読まないことがある
const LENGTH_WAIT_MS = 10_000

// 種類と大きさ。だめなら文言、よければ null
export function videoFileError(file: File): string | null {
  if (file.type !== VIDEO_TYPE || file.size === 0) return VIDEO_TYPE_MESSAGE
  return file.size > VIDEO_MAX_BYTES ? VIDEO_LIMIT_MESSAGE : null
}

// 長さ。url は手元のファイルの URL。分からないときは null（サーバーに任せる）
export function videoLengthError(url: string): Promise<string | null> {
  return new Promise((resolve) => {
    const video = document.createElement('video')

    function finish(result: string | null) {
      clearTimeout(timer)
      video.onloadedmetadata = null
      video.onerror = null
      resolve(result)
    }

    video.onloadedmetadata = () => {
      const seconds = video.duration
      const tooLong = Number.isFinite(seconds) && seconds > VIDEO_MAX_SECONDS
      finish(tooLong ? VIDEO_LIMIT_MESSAGE : null)
    }
    video.onerror = () => finish(VIDEO_TYPE_MESSAGE) // ブラウザが読めない
    const timer = setTimeout(() => finish(null), LENGTH_WAIT_MS)

    video.preload = 'metadata'
    video.src = url
  })
}
