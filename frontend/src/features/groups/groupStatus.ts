// 立場（myStatus）と参加方法で変わること（screen-design.md 4.5）
import type { Group, GroupOption } from './groupsApi'

export type GroupAction = 'join' | 'request' | 'withdraw' | 'leave' | 'settings'

// グループのページに出すボタンは1つ。管理者の「設定」は、することがある承認制だけ
export function groupAction(group: Group): GroupAction | null {
  if (group.myStatus === null) return group.joinPolicy === 'open' ? 'join' : 'request'
  if (group.myStatus === 'pending') return 'withdraw'
  if (group.myStatus === 'member') return 'leave'
  return group.joinPolicy === 'approval' ? 'settings' : null
}

// 管理者も、メンバーの1人。投稿できる人
export function isMember(group: Group): boolean {
  return group.myStatus === 'owner' || group.myStatus === 'member'
}

// グループの中身（投稿・イベント・メンバー）を見られるか
export function canSeeMembers(group: Group): boolean {
  return group.joinPolicy === 'open' || isMember(group)
}

// 投稿の「出す場所」の形
export function toOption({ id, name, joinPolicy }: Group): GroupOption {
  return { id, name, joinPolicy }
}

const STATUS_LABELS = { owner: '管理者', member: 'メンバー', pending: '承認待ち' }

export function statusLabel(group: Group): string {
  return group.myStatus === null ? '' : STATUS_LABELS[group.myStatus]
}

// 押したあとに画面の下に出す文言。参加と申請は返事で決める（開いている間に参加方法が変わることがある）。
// 取り下げと退会は、返事がどちらも null なので、押したボタンで決める
export function doneMessage(action: Exclude<GroupAction, 'settings'>, after: Group): string {
  if (action === 'withdraw') return '申請を取り下げました'
  if (action === 'leave') return 'グループを退会しました'
  if (after.myStatus === 'member') return '参加しました'
  return after.myStatus === 'pending' ? '参加を申請しました' : ''
}
