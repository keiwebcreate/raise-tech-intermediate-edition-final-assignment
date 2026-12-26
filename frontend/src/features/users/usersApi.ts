import { api } from '@/shared/api/client'

// プロフィールの基本（docs/features/book.md 8.3、形は detailed-design.md 3.1）。
// フォローの項目は、プロフィール・フォローの機能を作るときに足す
export type UserProfile = {
  id: number
  username: string
  displayName: string
  iconUrl: string | null
  isMe: boolean
  bio: string | null
  joinedAt: string
  readCount: number
}

export async function fetchProfile(username: string): Promise<UserProfile> {
  const { data } = await api.get<UserProfile>(`/users/${encodeURIComponent(username)}`)
  return data
}
