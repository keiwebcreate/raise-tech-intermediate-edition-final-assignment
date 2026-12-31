import type { JoinPolicy } from '@/features/groups/groupsApi'

// 出す場所が「自分のタイムライン」に戻ったこと。from は外れたグループの名前、
// id はその番号（記事を書く画面へ引き継ぐ。分からなければ省く）
export type DroppedPlace = { id?: number; from: string; message: string }
export const COPY_DROPPED_MESSAGE =
  '元のグループには投稿できないため、出す場所を『自分のタイムライン』にしました'
// 選んでいたグループが使えなくなったとき
export const DROPPED_MESSAGE =
  '「自分のタイムライン」に戻しました。ログインしている人全員が見られます'
// はじめから入っていたグループが使えなかったとき（理由の文を足す）
export const NOT_POSTABLE_MESSAGE = `このグループには投稿できません。${DROPPED_MESSAGE}`

// グループに投稿するときの「誰が見られるか」の1行（post.md 4.1）
export function placeHint(joinPolicy: JoinPolicy): string {
  return joinPolicy === 'approval'
    ? 'このグループのメンバーだけが見られます'
    : 'ログインしている人全員が見られます'
}
