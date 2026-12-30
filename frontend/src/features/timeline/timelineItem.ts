import type { TimelineItem } from './timelineApi'

// 一覧の行の key。元の投稿とリポストは同じ post.id で並ぶので、リポストした人も混ぜる
export function timelineItemKey(item: TimelineItem): string {
  return item.kind === 'repost'
    ? `repost-${item.repostedBy.id}-${item.post.id}`
    : `post-${item.post.id}`
}
