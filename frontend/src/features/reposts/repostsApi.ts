import type { UserListItem } from '@/features/users/usersApi'
import { api } from '@/shared/api/client'
import type { CursorPage } from '@/shared/useCursorList'

// リポストの API（docs/features/repost.md）
export type RepostResult = { reposted: boolean; repostCount: number }

export async function repostPost(id: number): Promise<RepostResult> {
  const { data } = await api.put<RepostResult>(`/posts/${id}/repost`)
  return data
}

export async function unrepostPost(id: number): Promise<RepostResult> {
  const { data } = await api.delete<RepostResult>(`/posts/${id}/repost`)
  return data
}

// リポストした人（新しくリポストした人から20件ずつ）
export async function fetchPostReposts(
  id: number,
  cursor: string | null,
): Promise<CursorPage<UserListItem>> {
  const { data } = await api.get<CursorPage<UserListItem>>(`/posts/${id}/reposts`, {
    params: cursor === null ? {} : { cursor },
  })
  return data
}
