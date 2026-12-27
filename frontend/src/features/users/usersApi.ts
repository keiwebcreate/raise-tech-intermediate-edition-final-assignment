import { api } from '@/shared/api/client'

// フォローのボタンを出す所で使う人の形（detailed-design.md 3.1 の UserListItem）
export type UserListItem = {
  id: number
  username: string
  displayName: string
  iconUrl: string | null
  isMe: boolean
  following: boolean // 自分がこの人をフォローしているか
  followedBy: boolean // この人が自分をフォローしているか
  bio: string | null
}

// プロフィール（profile.md 7.1、形は detailed-design.md 3.1）。draftCount は記事の機能で足す
export type UserProfile = UserListItem & {
  joinedAt: string
  followingCount: number
  followerCount: number
  readCount: number
}

export async function fetchProfile(username: string): Promise<UserProfile> {
  const { data } = await api.get<UserProfile>(`/users/${encodeURIComponent(username)}`)
  return data
}
