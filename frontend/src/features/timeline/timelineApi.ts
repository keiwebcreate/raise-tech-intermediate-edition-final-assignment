import type { Post } from '@/features/posts/postsApi'
import { api } from '@/shared/api/client'
import type { CursorPage } from '@/shared/useCursorList'

// タイムラインの API（docs/features/timeline.md 7章）。今は「すべて」の投稿だけ
export type TimelineItem = { kind: 'post'; post: Post }

export async function fetchTimeline(cursor: string | null): Promise<CursorPage<TimelineItem>> {
  const { data } = await api.get<CursorPage<TimelineItem>>('/timeline', {
    params: cursor === null ? {} : { cursor },
  })
  return data
}

// since（一覧の一番上の目印）より新しい、自分以外の投稿の数。一覧が空なら付けない
export async function fetchNewCount(since: string | null): Promise<number> {
  const { data } = await api.get<{ count: number }>('/timeline/new_count', {
    params: since === null ? {} : { since },
  })
  return data.count
}
