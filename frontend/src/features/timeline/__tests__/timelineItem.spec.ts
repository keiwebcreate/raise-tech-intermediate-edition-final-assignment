import { describe, expect, it } from 'vitest'
import { post } from '@/features/posts/__tests__/fixtures'
import type { TimelineItem } from '../timelineApi'
import { timelineItemKey } from '../timelineItem'

describe('timelineItemKey', () => {
  const repost = (userId: number, postId = 7): TimelineItem => ({
    kind: 'repost',
    post: post({ id: postId }),
    repostedBy: { ...post().author, id: userId },
    repostedAt: '2026-12-30T01:00:00Z',
  })
  it('元の投稿と別の2人のリポストのkeyは全部違う', () => {
    const items: TimelineItem[] = [{ kind: 'post', post: post({ id: 7 }) }, repost(2), repost(3)]
    expect(items.map(timelineItemKey)).toEqual(['post-7', 'repost-2-7', 'repost-3-7'])
    expect(new Set(items.map(timelineItemKey)).size).toBe(3)
  })
  it('人と投稿のidを入れ替えても、数字の区切りを取り違えても重ならない', () => {
    const keys = [repost(2, 7), repost(7, 2), repost(1, 23), repost(12, 3)].map(timelineItemKey)
    expect(new Set(keys).size).toBe(4)
  })
})
