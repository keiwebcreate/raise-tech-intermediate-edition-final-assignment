import type { UserListItem } from '@/features/users/usersApi'
import { api } from '@/shared/api/client'
import type { CursorPage } from '@/shared/useCursorList'

// フォローの API（docs/features/profile.md 7.2）
export type FollowResult = { following: boolean; followerCount: number } // 相手のフォロワー数
export type FollowListName = 'following' | 'followers'

const userUrl = (username: string) => `/users/${encodeURIComponent(username)}`

export async function followUser(username: string): Promise<FollowResult> {
  const { data } = await api.put<FollowResult>(`${userUrl(username)}/follow`)
  return data
}

export async function unfollowUser(username: string): Promise<FollowResult> {
  const { data } = await api.delete<FollowResult>(`${userUrl(username)}/follow`)
  return data
}

export async function fetchFollowList(
  username: string,
  list: FollowListName,
  cursor: string | null,
): Promise<CursorPage<UserListItem>> {
  const { data } = await api.get<CursorPage<UserListItem>>(`${userUrl(username)}/${list}`, {
    params: cursor === null ? {} : { cursor },
  })
  return data
}
