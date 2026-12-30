import type { Post } from '@/features/posts/postsApi'
import { api } from '@/shared/api/client'
import type { CursorPage } from '@/shared/useCursorList'

// タイムラインの API（docs/features/timeline.md 7章）
export type TimelineTab = 'all' | 'following' | 'groups'
// repost は「〇〇さんがリポスト」の行。post は元の投稿
export type TimelineItem =
  | { kind: 'post'; post: Post }
  | { kind: 'repost'; post: Post; repostedBy: Post['author']; repostedAt: string }

export async function fetchTimeline(
  tab: TimelineTab,
  cursor: string | null,
): Promise<CursorPage<TimelineItem>> {
  const { data } = await api.get<CursorPage<TimelineItem>>('/timeline', {
    params: cursor === null ? { tab } : { tab, cursor },
  })
  return data
}

// since（一覧の一番上の目印）より新しい、自分以外の投稿の数。一覧が空なら付けない
export async function fetchNewCount(tab: TimelineTab, since: string | null): Promise<number> {
  const { data } = await api.get<{ count: number }>('/timeline/new_count', {
    params: since === null ? { tab } : { tab, since },
  })
  return data.count
}

// 1人の投稿（プロフィールの「投稿」タブ。profile.md 7.1）
export async function fetchUserPosts(
  username: string,
  cursor: string | null,
): Promise<CursorPage<TimelineItem>> {
  const { data } = await api.get<CursorPage<TimelineItem>>(
    `/users/${encodeURIComponent(username)}/posts`,
    { params: cursor === null ? {} : { cursor } },
  )
  return data
}
