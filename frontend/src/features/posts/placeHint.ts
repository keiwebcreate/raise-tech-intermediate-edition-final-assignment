import type { JoinPolicy } from '@/features/groups/groupsApi'

// グループに投稿するときの「誰が見られるか」の1行（post.md 4.1）
export function placeHint(joinPolicy: JoinPolicy): string {
  return joinPolicy === 'approval'
    ? 'このグループのメンバーだけが見られます'
    : 'ログインしている人全員が見られます'
}
