import type { ApiError } from '@/shared/api/errors'

// サーバーの文言をそのまま出すもの（消されていた・別のアカウントに切り替わっていた）
const SHOWN_CODES = ['POST_NOT_FOUND', 'COMMENT_NOT_FOUND', 'USER_CHANGED']

// いいねに失敗したときの文言（投稿とコメントで同じ。like.md 5章）
export function likeFailureMessage({ code, message }: ApiError): string {
  return SHOWN_CODES.includes(code) ? message : 'いいねに失敗しました'
}
