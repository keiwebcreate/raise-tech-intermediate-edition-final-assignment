import { defineStore } from 'pinia'
import { watch } from 'vue'

import { useAuthStore } from '@/features/auth/authStore'
import { emitPostEvent } from '@/features/posts/postEvents'
import type { Post, PostDetail } from '@/features/posts/postsApi'
import { toApiError } from '@/shared/api/errors'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { createToggleStates } from '@/shared/toggleStates'
import { repostPost, unrepostPost } from './repostsApi'

type RepostTarget = Post | PostDetail

// サーバーの文をそのまま出す失敗。ほかは、どれも同じ文にする
const SERVER_MESSAGE_CODES = ['REPOST_NOT_ALLOWED', 'POST_NOT_FOUND', 'USER_CHANGED']

// 投稿ごとのリポストの状態を、ここにまとめる（repost.md 4章。いいねと同じ形）
export const useRepostStore = defineStore('repost', () => {
  const snackbar = useSnackbarStore()

  const states = createToggleStates({
    async send(id, reposted) {
      const result = await (reposted ? repostPost(id) : unrepostPost(id))
      return result.repostCount
    },
    onError(id, error) {
      const { code, message } = toApiError(error)
      snackbar.show(SERVER_MESSAGE_CODES.includes(code) ? message : 'リポストに失敗しました')
      // 消されていた投稿は、一覧から外す（詳細なら前の画面へ）
      if (code === 'POST_NOT_FOUND') emitPostEvent({ type: 'deleted', id })
    },
  })

  // ログアウト・期限切れ・別の人のログインで、必ず空にする
  const auth = useAuthStore()
  watch(() => auth.user?.id, states.clear, { flush: 'sync' })

  function isReposted(post: RepostTarget): boolean {
    return states.isOn(post.id, post.reposted)
  }

  function repostCount(post: RepostTarget): number {
    return states.count(post.id, post.repostCount)
  }

  function toggle(post: RepostTarget) {
    states.set(post.id, { on: post.reposted, count: post.repostCount }, !isReposted(post))
  }

  // 画面が新しく読んだ値で上書きする
  function learn(posts: RepostTarget[], since: number) {
    states.learn(
      posts.map((post) => ({ id: post.id, on: post.reposted, count: post.repostCount })),
      since,
    )
  }

  return { isReposted, repostCount, toggle, mark: states.mark, learn }
})
