import { withAuthLock } from '@/shared/api/authLock'
import { api } from '@/shared/api/client'

// 認証の API（docs/features/authentication.md 8章）
export type Me = {
  id: number
  email: string
  username: string
  displayName: string
  iconUrl: string | null
}
export type LoginInput = { email: string; password: string }
export type SignupInput = LoginInput & { username: string; displayName: string }

export async function fetchCsrfToken(): Promise<void> {
  await api.get('/auth/csrf')
}

export async function fetchMe(): Promise<Me> {
  const { data } = await api.get<Me>('/auth/me')
  return data
}

export async function login(input: LoginInput): Promise<Me> {
  const { data } = await api.post<Me>('/auth/login', input)
  return data
}

export async function signup(input: SignupInput): Promise<Me> {
  const { data } = await api.post<Me>('/auth/signup', input)
  return data
}

// refresh と同じ鍵を使う（ログアウトの最中に、ほかのタブがログインを更新しないように）
export async function logout(): Promise<void> {
  await withAuthLock(() => api.post('/auth/logout'))
}

// 退会の下見。退会すると消えるもの（authentication.md 8章）
export type AccountDeletionPreview = {
  groups: { id: number; name: string; memberCount: number }[]
  hostedEvents: {
    postId: number
    title: string
    startsAt: string
    endsAt: string
    participantCount: number
    waitingCount: number
  }[]
  applications: {
    postId: number
    title: string
    startsAt: string
    myRole: 'participating' | 'waiting'
  }[]
}

// 下見と退会は、開いている人の ID を付ける（別の人に替わっていたら断られる）
export async function fetchWithdrawalPreview(): Promise<AccountDeletionPreview> {
  const { data } = await api.get<AccountDeletionPreview>('/auth/withdrawal_preview', {
    verifyUser: true,
  })
  return data
}

// withAuthLock で囲まない（401 のあとの更新が同じ鍵を待って、お互いに止まる）
export async function withdraw(password: string): Promise<void> {
  await api.post('/auth/withdraw', { password }, { verifyUser: true })
}
