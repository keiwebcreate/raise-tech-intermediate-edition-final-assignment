import { defineStore } from 'pinia'
import { watch } from 'vue'

import { useAuthStore } from '@/features/auth/authStore'
import { emitPostEvent } from '@/features/posts/postEvents'
import type { Post, PostDetail } from '@/features/posts/postsApi'
import { toApiError } from '@/shared/api/errors'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { createToggleStates } from '@/shared/toggleStates'
import { likePost, unlikePost } from './likeApi'

type LikeTarget = Post | PostDetail

// 投稿ごとのいいねの状態を、ここにまとめる（like.md 4.1）
export const usePostLikeStore = defineStore('postLike', () => {
  const snackbar = useSnackbarStore()

  const states = createToggleStates({
    async send(id, liked) {
      const result = await (liked ? likePost(id) : unlikePost(id))
      return result.likeCount
    },
    onError(id, error) {
      const failure = toApiError(error)
      const gone = failure.code === 'POST_NOT_FOUND'
      snackbar.show(
        gone || failure.code === 'USER_CHANGED' ? failure.message : 'いいねに失敗しました',
      )
      // 消されていた投稿は、一覧から外す（詳細なら前の画面へ）
      if (gone) emitPostEvent({ type: 'deleted', id })
    },
  })

  // ログアウト・期限切れ・別の人のログインで、必ず空にする
  const auth = useAuthStore()
  watch(() => auth.user?.id, states.clear, { flush: 'sync' })

  function isLiked(post: LikeTarget): boolean {
    return states.isOn(post.id, post.liked)
  }

  function likeCount(post: LikeTarget): number {
    return states.count(post.id, post.likeCount)
  }

  function toggle(post: LikeTarget) {
    states.set(post.id, { on: post.liked, count: post.likeCount }, !isLiked(post))
  }

  // 画面が新しく読んだ値で上書きする
  function learn(posts: LikeTarget[], since: number) {
    states.learn(
      posts.map((post) => ({ id: post.id, on: post.liked, count: post.likeCount })),
      since,
    )
  }

  return { isLiked, likeCount, toggle, mark: states.mark, learn }
})
