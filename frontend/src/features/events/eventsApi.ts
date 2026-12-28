// イベントの API と型（docs/features/event.md 7章、形は detailed-design.md 3.4）
import type { Post } from '@/features/posts/postsApi'
import type { UserListItem } from '@/features/users/usersApi'
import { api } from '@/shared/api/client'
import type { CursorPage } from '@/shared/useCursorList'

export type EventStatus = 'open' | 'full' | 'closed' | 'ongoing' | 'ended' | 'canceled'
export type EventRole = 'host' | 'participating' | 'waiting'

export type EventSummary = {
  title: string
  startsAt: string
  endsAt: string
  deadlineAt: string
  locationType: 'venue' | 'online'
  venue: string | null
  capacity: number
  participantCount: number
  waitingCount: number
  status: EventStatus
  myRole: EventRole | null
  myWaitingNumber: number | null
}

export type EventDetail = EventSummary & {
  participantsPreview: Post['author'][] // 申し込んだ順に5人まで。開催者は入らない
  onlineUrl?: string // 開催者・参加者への返事にだけある
}

export type EventParticipants = {
  host: UserListItem
  participants: UserListItem[] // 申し込んだ順
  waitingCount: number
  waiting?: { number: number; user: UserListItem }[] // 開催者への返事にだけある。100人まで
}

// 開くときに送る中身。日時は時差の付いた ISO 8601。選んでいないほうの場所のキーは入れない
export type EventInput = {
  title: string
  startsAt: string
  endsAt: string
  capacity: number
  deadlineAt: string
} & ({ locationType: 'venue'; venue: string } | { locationType: 'online'; onlineUrl: string })

export async function applyToEvent(postId: number): Promise<EventDetail> {
  const { data } = await api.put<EventDetail>(`/posts/${postId}/participation`)
  return data
}

export async function cancelParticipation(postId: number): Promise<EventDetail> {
  const { data } = await api.delete<EventDetail>(`/posts/${postId}/participation`)
  return data
}

// 中止（開催者だけ）。返事には URL が入っているので、一覧へ渡す前に toSummary を通す
export async function cancelEvent(postId: number): Promise<EventDetail> {
  const { data } = await api.post<EventDetail>(`/posts/${postId}/event_cancellation`)
  return data
}

export async function fetchParticipants(postId: number): Promise<EventParticipants> {
  const { data } = await api.get<EventParticipants>(`/posts/${postId}/participants`)
  return data
}

export type MyEventsTab = 'upcoming' | 'hosting' | 'past'

// 自分のイベント（S-15。event.md 4.10）。返る投稿のイベントに、オンラインの URL は入らない
export async function fetchMyEvents(
  tab: MyEventsTab,
  cursor: string | null,
): Promise<CursorPage<Post>> {
  const { data } = await api.get<CursorPage<Post>>('/events', {
    params: cursor === null ? { tab } : { tab, cursor },
  })
  return data
}

// 一覧の形にする。オンラインの URL と参加者のアイコンは、キーごと落とす
export function toSummary({
  onlineUrl: _onlineUrl,
  participantsPreview: _participantsPreview,
  ...summary
}: EventDetail): EventSummary {
  return summary
}
