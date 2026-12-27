import { defineStore } from 'pinia'
import { watch } from 'vue'

import { useAuthStore } from '@/features/auth/authStore'
import { toApiError } from '@/shared/api/errors'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { createToggleStates } from '@/shared/toggleStates'
import { emitCommentEvent } from './commentEvents'
import { likeComment, unlikeComment, type Comment } from './commentsApi'

// コメントごとのいいねの状態を、ここにまとめる（like.md 4.1）
export const useCommentLikeStore = defineStore('commentLike', () => {
  const snackbar = useSnackbarStore()

  const states = createToggleStates({
    async send(id, liked) {
      const result = await (liked ? likeComment(id) : unlikeComment(id))
      return result.likeCount
    },
    onError(id, error) {
      const failure = toApiError(error)
      const gone = failure.code === 'COMMENT_NOT_FOUND'
      snackbar.show(
        gone || failure.code === 'USER_CHANGED' ? failure.message : 'いいねに失敗しました',
      )
      // 消されていたコメントは、一覧から外す
      if (gone) emitCommentEvent({ type: 'gone', id })
    },
  })

  // ログアウト・期限切れ・別の人のログインで、必ず空にする
  const auth = useAuthStore()
  watch(() => auth.user?.id, states.clear, { flush: 'sync' })

  function isLiked(comment: Comment): boolean {
    return states.isOn(comment.id, comment.liked)
  }

  function likeCount(comment: Comment): number {
    return states.count(comment.id, comment.likeCount)
  }

  function toggle(comment: Comment) {
    states.set(comment.id, { on: comment.liked, count: comment.likeCount }, !isLiked(comment))
  }

  // 画面が新しく読んだ値で上書きする
  function learn(comments: Comment[], since: number) {
    states.learn(
      comments.map((comment) => ({
        id: comment.id,
        on: comment.liked,
        count: comment.likeCount,
      })),
      since,
    )
  }

  return { isLiked, likeCount, toggle, mark: states.mark, learn }
})
