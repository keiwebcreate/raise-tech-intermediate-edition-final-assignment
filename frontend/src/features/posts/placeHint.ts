import type { JoinPolicy } from '@/features/groups/groupsApi'

// 出す場所が「自分のタイムライン」に戻ったこと。from は外れたグループの名前
export type DroppedPlace = { from: string; message: string }
export const COPY_DROPPED_MESSAGE =
  '元のグループには投稿できないため、出す場所を『自分のタイムライン』にしました'

// グループに投稿するときの「誰が見られるか」の1行（post.md 4.1）
export function placeHint(joinPolicy: JoinPolicy): string {
  return joinPolicy === 'approval'
    ? 'このグループのメンバーだけが見られます'
    : 'ログインしている人全員が見られます'
}
