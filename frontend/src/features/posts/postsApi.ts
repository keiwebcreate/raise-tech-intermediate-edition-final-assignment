import type { Book } from '@/features/books/booksApi'
import { api } from '@/shared/api/client'

// 投稿の API（docs/features/post.md 7.2、形は detailed-design.md 3.3）。
// 返事の項目は、機能ができた分だけ（画像・いいねの数などは、それぞれの機能で足す）
export type Post = {
  id: number
  type: 'normal' | 'event' | 'article'
  content: string
  author: { id: number; username: string; displayName: string; iconUrl: string | null }
  book: Book | null
  createdAt: string
  editedAt: string | null
  mine: boolean
  canDelete: boolean
}

export async function createPost(content: string): Promise<Post> {
  const { data } = await api.post<Post>('/posts', { type: 'normal', content })
  return data
}

export async function fetchPost(id: number): Promise<Post> {
  const { data } = await api.get<Post>(`/posts/${id}`)
  return data
}

// 本は送らない（付いている本はそのまま残る。本を替えるのは、本を付ける画面を作るとき）
export async function updatePost(id: number, content: string): Promise<Post> {
  const { data } = await api.patch<Post>(`/posts/${id}`, { content })
  return data
}

export async function deletePost(id: number): Promise<void> {
  await api.delete(`/posts/${id}`)
}
