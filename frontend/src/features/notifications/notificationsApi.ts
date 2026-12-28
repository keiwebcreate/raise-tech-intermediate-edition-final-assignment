// 通知の API と型（docs/features/notification.md 7章、形は detailed-design.md 3.6）
import type { Post } from '@/features/posts/postsApi'
import { api } from '@/shared/api/client'
import type { CursorPage } from '@/shared/useCursorList'

export type NotificationType =
  | 'post_liked'
  | 'comment_liked'
  | 'post_commented'
  | 'comment_replied'
  | 'followed'
  | 'post_reposted'
  | 'event_applied'
  | 'event_waitlisted'
  | 'event_participation_canceled'
  | 'event_promoted'
  | 'event_time_changed'
  | 'event_place_changed'
  | 'event_canceled'
  | 'event_application_revoked'
  | 'group_join_requested'
  | 'group_join_approved'
  | 'group_deleted'

// 名前がブラウザの Notification と重なるので、Item を付ける
export type NotificationItem = {
  id: number
  type: NotificationType
  actor: Post['author'] | null // した人。人のしたことでなければ null
  subjectText: string | null // イベントの題名・グループ名
  excerpt: string | null // コメント・返信の先頭
  postId: number | null
  commentId: number | null
  groupId: number | null
  isArticle: boolean
  readAt: string | null
  createdAt: string
}

// 通知は中身が全部その人のものなので、読み込みにも verifyUser を付ける
export async function fetchNotifications(
  cursor: string | null,
): Promise<CursorPage<NotificationItem>> {
  const { data } = await api.get<CursorPage<NotificationItem>>('/notifications', {
    params: { ...(cursor !== null && { cursor }) },
    verifyUser: true,
  })
  return data
}

export async function fetchUnreadCount(): Promise<number> {
  const { data } = await api.get<{ count: number }>('/notifications/unread_count', {
    verifyUser: true,
  })
  return data.count
}

// untilId 以下の未読を既読にする。返すのは、既読にした日時
export async function markNotificationsRead(untilId: number): Promise<string> {
  const { data } = await api.post<{ readAt: string }>('/notifications/read', { untilId })
  return data.readAt
}
