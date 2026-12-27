import { toApiError } from '@/shared/api/errors'
import { SAVE_FAILED_MESSAGE } from '@/shared/messages'

// 本を取り込む・開くときの失敗の文言（検索の画面と、本を選ぶモーダルで同じ）
export function bookActionMessage(failure: unknown): string {
  const { status, message } = toApiError(failure)
  return (status ?? 0) >= 500 ? SAVE_FAILED_MESSAGE : message
}
