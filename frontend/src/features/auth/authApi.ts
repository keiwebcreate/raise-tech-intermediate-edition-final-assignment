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
