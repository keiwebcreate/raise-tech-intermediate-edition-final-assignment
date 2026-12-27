import type { Book } from '@/features/books/booksApi'
import type { UserListItem } from '@/features/users/usersApi'
import { api } from '@/shared/api/client'
import type { CursorPage } from '@/shared/useCursorList'

// 投稿の API（docs/features/post.md 7.2、形は detailed-design.md 3.3）。
// 返事の項目は、機能ができた分だけ（画像などは、それぞれの機能で足す）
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
  likeCount: number
  liked: boolean // 見ている自分がいいねしたか
}

// 投稿の詳細の形。投稿した人にフォローのボタンを出すので、author に項目が多い
export type PostDetail = Omit<Post, 'author'> & { author: UserListItem }

// 値が undefined の項目は送られない
export async function createPost(input: { content: string; bookId?: number }): Promise<Post> {
  const { data } = await api.post<Post>('/posts', { type: 'normal', ...input })
  return data
}

export async function fetchPost(id: number): Promise<PostDetail> {
  const { data } = await api.get<PostDetail>(`/posts/${id}`)
  return data
}

// 本のページの「投稿」タブ（book.md 8.2）
export async function fetchBookPosts(
  bookId: number,
  cursor: string | null,
): Promise<CursorPage<Post>> {
  const { data } = await api.get<CursorPage<Post>>(`/books/${bookId}/posts`, {
    params: cursor === null ? {} : { cursor },
  })
  return data
}

// bookId は、本を変えたときだけ入れる（null は本を外す。送らなければ今の本のまま）
export async function updatePost(
  id: number,
  input: { content: string; bookId?: number | null },
): Promise<Post> {
  const { data } = await api.patch<Post>(`/posts/${id}`, input)
  return data
}

export async function deletePost(id: number): Promise<void> {
  await api.delete(`/posts/${id}`)
}
