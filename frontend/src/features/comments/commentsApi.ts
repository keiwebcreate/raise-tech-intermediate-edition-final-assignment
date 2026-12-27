import type { LikeResult } from '@/features/likes/likeApi'
import type { UserListItem } from '@/features/users/usersApi'
import { api } from '@/shared/api/client'
import type { CursorPage } from '@/shared/useCursorList'

// コメントの API（docs/features/comment.md 7章、形は detailed-design.md 3.6）
export const COMMENT_MAX_LENGTH = 280

export type Comment = {
  id: number
  postId: number
  parentCommentId: number | null // 投稿へのコメントは null
  rootCommentId: number | null
  replyTo: { id: number; username: string; displayName: string; iconUrl: string | null } | null
  content: string
  author: UserListItem
  createdAt: string
  likeCount: number
  liked: boolean // 見ている自分がいいねしたか
  replyCount: number // 直接の返信の数
  threadReplyCount: number // 下に並ぶ返信すべての数（投稿へのコメントだけ）
  mine: boolean
  canDelete: boolean
}

const query = (cursor: string | null) => ({ params: cursor === null ? {} : { cursor } })

// 投稿に直接付いたコメント（古い順に50件ずつ）
export async function fetchComments(
  postId: number,
  cursor: string | null,
): Promise<CursorPage<Comment>> {
  const { data } = await api.get<CursorPage<Comment>>(`/posts/${postId}/comments`, query(cursor))
  return data
}

// 一番上のコメントの下に並ぶ返信すべて（返信の返信も。古い順に50件ずつ）
export async function fetchReplies(
  rootId: number,
  cursor: string | null,
): Promise<CursorPage<Comment>> {
  const { data } = await api.get<CursorPage<Comment>>(`/comments/${rootId}/replies`, query(cursor))
  return data
}

export async function createComment(
  postId: number,
  input: { content: string; parentCommentId?: number; requestKey?: string },
): Promise<Comment> {
  const { data } = await api.post<Comment>(`/posts/${postId}/comments`, input)
  return data
}

export async function deleteComment(id: number): Promise<void> {
  await api.delete(`/comments/${id}`)
}

export async function likeComment(id: number): Promise<LikeResult> {
  const { data } = await api.put<LikeResult>(`/comments/${id}/like`)
  return data
}

export async function unlikeComment(id: number): Promise<LikeResult> {
  const { data } = await api.delete<LikeResult>(`/comments/${id}/like`)
  return data
}

// コメントにいいねした人（新しくいいねした人から20件ずつ）
export async function fetchCommentLikes(
  id: number,
  cursor: string | null,
): Promise<CursorPage<UserListItem>> {
  const { data } = await api.get<CursorPage<UserListItem>>(`/comments/${id}/likes`, query(cursor))
  return data
}
