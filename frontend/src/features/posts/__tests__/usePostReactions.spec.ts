import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { usePostLikeStore } from '@/features/likes/postLikeStore'
import * as likeApi from '@/features/likes/likeApi'
import { useRepostStore } from '@/features/reposts/repostStore'
import * as repostsApi from '@/features/reposts/repostsApi'
import { usePostReactions } from '../usePostReactions'
import { post, postDetail } from './fixtures'

vi.mock('@/features/likes/likeApi')
vi.mock('@/features/reposts/repostsApi')

describe('usePostReactions', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    setActivePinia(createPinia())
    vi.mocked(likeApi.likePost).mockResolvedValue({ liked: true, likeCount: 3 })
    vi.mocked(repostsApi.repostPost).mockResolvedValue({ reposted: true, repostCount: 5 })
  })
  it('投稿と詳細の、いいねとリポストを両方覚える', () => {
    const reactions = usePostReactions()
    reactions.learn(
      [
        post({ liked: true, likeCount: 4, reposted: true, repostCount: 8 }),
        postDetail({ id: 2, liked: true, likeCount: 6, reposted: true, repostCount: 9 }),
      ],
      reactions.mark(),
    )
    for (const [id, likes, reposts] of [
      [1, 4, 8],
      [2, 6, 9],
    ] as const) {
      const target = post({ id })
      expect(usePostLikeStore().isLiked(target)).toBe(true)
      expect(usePostLikeStore().likeCount(target)).toBe(likes)
      expect(useRepostStore().isReposted(target)).toBe(true)
      expect(useRepostStore().repostCount(target)).toBe(reposts)
    }
  })
  it.each(['いいね', 'リポスト'] as const)(
    '読み始めたあと%sだけ押したら、その側だけ古い値で上書きしない',
    async (side) => {
      const reactions = usePostReactions()
      const likes = usePostLikeStore()
      const reposts = useRepostStore()
      const mark = reactions.mark()
      ;(side === 'いいね' ? likes : reposts).toggle(post())
      await flushPromises()
      reactions.learn([post({ likeCount: 10, repostCount: 20 })], mark)
      expect(likes.isLiked(post())).toBe(side === 'いいね')
      expect(likes.likeCount(post())).toBe(side === 'いいね' ? 3 : 10)
      expect(reposts.isReposted(post())).toBe(side === 'リポスト')
      expect(reposts.repostCount(post())).toBe(side === 'リポスト' ? 5 : 20)
    },
  )
})
