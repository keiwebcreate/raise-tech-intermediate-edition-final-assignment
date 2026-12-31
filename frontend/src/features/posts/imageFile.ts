import { toApiError } from '@/shared/api/errors'
import { IMAGE_MAX_BYTES, IMAGE_TYPES } from './postLimits'

// 画像を送る所（投稿・記事）で共用する文言の決まり

// 送る前に画面で分かる誤り。サーバーでも確かめる（post.md 3章・5章）
export function invalidImageReason(file: File): string | null {
  if (!IMAGE_TYPES.includes(file.type)) return 'JPEG・PNG・WebP・GIF の画像を選んでください'
  if (file.size > IMAGE_MAX_BYTES) return '画像は1枚5MBまでです'
  return null
}

export function uploadFailureMessage(error: unknown): string {
  const failure = toApiError(error)
  // 返事がない（通信が切れた）・サーバーの失敗は、送る途中の失敗として出す（post.md 5章）
  const sendFailed = failure.status === null || failure.status >= 500
  return failure.fieldErrors.file ?? (sendFailed ? '画像の送信に失敗しました' : failure.message)
}
