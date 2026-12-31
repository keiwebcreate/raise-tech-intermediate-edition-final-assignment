import { api } from '@/shared/api/client'
import type { CursorPage } from '@/shared/useCursorList'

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

// プロフィール（profile.md 7.1、形は detailed-design.md 3.1）
export type UserProfile = UserListItem & {
  joinedAt: string
  followingCount: number
  followerCount: number
  readCount: number
  draftCount: number | null // 記事の下書きの数。自分のプロフィールでだけ入る
}

export async function fetchProfile(username: string): Promise<UserProfile> {
  const { data } = await api.get<UserProfile>(`/users/${encodeURIComponent(username)}`)
  return data
}

// ユーザー名・表示名の一部で探す（user-search.md 7章）
export async function searchUsers(
  q: string,
  cursor: string | null,
): Promise<CursorPage<UserListItem>> {
  const { data } = await api.get<CursorPage<UserListItem>>('/users', {
    params: cursor === null ? { q } : { q, cursor },
  })
  return data
}

// アイコンの画像を一時置き場へ送る（post.md 7.1）。返る url は、400×400 に直した画像の見本
export async function uploadIcon(file: File): Promise<{ key: string; url: string }> {
  const body = new FormData()
  body.append('file', file)
  const { data } = await api.post<{ key: string; url: string }>('/media/icons', body)
  return data
}

// 自分のプロフィールを直す（profile.md 7.1）。iconKey は、送らなければそのまま・null で外す
export async function updateProfile(input: {
  displayName: string
  bio: string
  iconKey?: string | null
}): Promise<UserProfile> {
  const { data } = await api.patch<UserProfile>('/users/me', input)
  return data
}
