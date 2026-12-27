import type { UserListItem } from '@/features/users/usersApi'
import { api } from '@/shared/api/client'
import type { CursorPage } from '@/shared/useCursorList'

// 投稿のいいねの API（docs/features/like.md 7章）
export type LikeResult = { liked: boolean; likeCount: number }

export async function likePost(id: number): Promise<LikeResult> {
  const { data } = await api.put<LikeResult>(`/posts/${id}/like`)
  return data
}

export async function unlikePost(id: number): Promise<LikeResult> {
  const { data } = await api.delete<LikeResult>(`/posts/${id}/like`)
  return data
}

// いいねした人（新しくいいねした人から20件ずつ）
export async function fetchPostLikes(
  id: number,
  cursor: string | null,
): Promise<CursorPage<UserListItem>> {
  const { data } = await api.get<CursorPage<UserListItem>>(`/posts/${id}/likes`, {
    params: cursor === null ? {} : { cursor },
  })
  return data
}
