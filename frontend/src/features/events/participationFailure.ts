// 申し込み・取り消しが失敗したあとの扱い（event.md 4.3・4.4）。投稿の詳細と自分のイベントで同じ
import type { ApiError } from '@/shared/api/errors'

// 返事が届かない・サーバーの中の失敗では、実はできていることがある
export const resultUnknown = ({ status }: ApiError): boolean => status === null || status >= 500

// keep：表示を変えない／remove：投稿がもうないので消す／reload：表示が古いので読み直す
export function afterFailure(error: ApiError): 'keep' | 'remove' | 'reload' {
  // 読み直すと新しい人の Cookie で送られ、前の人の画面にほかの人の情報が入るので、何もしない
  if (error.code === 'USER_CHANGED') return 'keep'
  if (error.code === 'POST_NOT_FOUND') return 'remove'
  const stale = resultUnknown(error) || error.status === 409 || error.status === 422
  return stale ? 'reload' : 'keep'
}
