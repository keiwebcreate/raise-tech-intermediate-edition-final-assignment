import { usePostLikeStore } from '@/features/likes/postLikeStore'
import { useRepostStore } from '@/features/reposts/repostStore'
import type { Post, PostDetail } from './postsApi'

export type Mark = { likes: number; reposts: number }

// 投稿を読んだ画面が、いいねとリポストの状態をまとめて覚える。
// 読み始める前に mark() を呼び、返事が届いたら learn() に渡す
export function usePostReactions() {
  const likes = usePostLikeStore()
  const reposts = useRepostStore()

  function mark(): Mark {
    return { likes: likes.mark(), reposts: reposts.mark() }
  }

  function learn(posts: (Post | PostDetail)[], since: Mark) {
    likes.learn(posts, since.likes)
    reposts.learn(posts, since.reposts)
  }

  return { mark, learn }
}
