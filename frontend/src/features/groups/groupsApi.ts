// グループの API と型（docs/features/group.md 7章、形は detailed-design.md 3.6・3.7）
import type { UserListItem } from '@/features/users/usersApi'
import { api } from '@/shared/api/client'
import type { CursorPage } from '@/shared/useCursorList'

export type JoinPolicy = 'open' | 'approval'
export type GroupStatus = 'owner' | 'member' | 'pending'

// 投稿の「出す場所」の1件。投稿の返事の group も同じ形
export type GroupOption = { id: number; name: string; joinPolicy: JoinPolicy }

export type Group = {
  id: number
  name: string
  description: string | null
  joinPolicy: JoinPolicy
  memberCount: number // 承認待ちは入らない
  owner: { id: number; username: string; displayName: string; iconUrl: string | null }
  myStatus: GroupStatus | null
  createdAt: string
  // いま退会すると取り消しになる申し込みの数。1件の返事にだけ入る（group.md 7章）
  applicationsToCancel?: number
}

export type GroupMember = { user: UserListItem; joinedAt: string; isOwner: boolean }
export type GroupJoinRequest = { user: UserListItem; requestedAt: string }
export type GroupInput = { name: string; description?: string; joinPolicy: JoinPolicy }
// 直すときは、変わった項目だけ。説明の null は「消す」
export type GroupPatch = { name?: string; description?: string | null; joinPolicy?: JoinPolicy }

export async function fetchJoinedGroups(cursor: string | null): Promise<CursorPage<Group>> {
  const { data } = await api.get<CursorPage<Group>>('/groups', {
    params: { tab: 'joined', ...(cursor !== null && { cursor }) },
  })
  return data
}

// 自分が投稿できる（参加中の）グループの全部
export async function fetchPostableGroups(): Promise<GroupOption[]> {
  const { data } = await api.get<{ items: GroupOption[] }>('/groups/postable')
  return data.items
}

export async function exploreGroups(q: string, cursor: string | null): Promise<CursorPage<Group>> {
  const { data } = await api.get<CursorPage<Group>>('/groups', {
    params: { tab: 'explore', ...(q && { q }), ...(cursor !== null && { cursor }) },
  })
  return data
}

// verifyUser は、別のタブで別の人に切り替わっていたら断ってほしい読み込み（退会の前後）にだけ付ける
export async function fetchGroup(id: number, options?: { verifyUser?: boolean }): Promise<Group> {
  const { data } = await api.get<Group>(`/groups/${id}`, options)
  return data
}

export async function createGroup(input: GroupInput): Promise<Group> {
  const { data } = await api.post<Group>('/groups', input)
  return data
}

// ここから3つは管理者の操作（group.md 7.3）
export async function updateGroup(id: number, patch: GroupPatch): Promise<Group> {
  const { data } = await api.patch<Group>(`/groups/${id}`, patch)
  return data
}

export async function deleteGroup(id: number): Promise<void> {
  await api.delete(`/groups/${id}`)
}

export async function removeGroupMember(id: number, username: string): Promise<void> {
  await api.delete(`/groups/${id}/members/${encodeURIComponent(username)}`)
}

// 参加と申請。どちらになるかは、サーバーが参加方法で決める
export async function joinGroup(id: number): Promise<Group> {
  const { data } = await api.put<Group>(`/groups/${id}/membership`)
  return data
}

// 退会と申請の取り下げ
export async function leaveGroup(id: number): Promise<Group> {
  const { data } = await api.delete<Group>(`/groups/${id}/membership`)
  return data
}

async function fetchPeople<T>(path: string, cursor: string | null): Promise<CursorPage<T>> {
  const { data } = await api.get<CursorPage<T>>(path, {
    params: cursor === null ? undefined : { cursor },
  })
  return data
}

export function fetchGroupMembers(id: number, cursor: string | null) {
  return fetchPeople<GroupMember>(`/groups/${id}/members`, cursor)
}

export function fetchJoinRequests(id: number, cursor: string | null) {
  return fetchPeople<GroupJoinRequest>(`/groups/${id}/requests`, cursor)
}

export async function approveRequest(id: number, username: string): Promise<GroupMember> {
  const { data } = await api.put<GroupMember>(
    `/groups/${id}/members/${encodeURIComponent(username)}`,
  )
  return data
}

export async function rejectRequest(id: number, username: string): Promise<void> {
  await api.delete(`/groups/${id}/requests/${encodeURIComponent(username)}`)
}
