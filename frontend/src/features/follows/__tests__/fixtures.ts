import type { UserListItem, UserProfile } from '@/features/users/usersApi'

export function user(values: Partial<UserListItem> = {}): UserListItem {
  return {
    id: 2,
    username: 'hanako',
    displayName: '花子',
    iconUrl: null,
    isMe: false,
    following: false,
    followedBy: false,
    bio: null,
    ...values,
  }
}

export function profile(values: Partial<UserProfile> = {}): UserProfile {
  return {
    ...user(),
    joinedAt: '2026-12-01T00:00:00.000Z',
    followingCount: 12,
    followerCount: 34,
    readCount: 25,
    draftCount: null,
    ...values,
  }
}
