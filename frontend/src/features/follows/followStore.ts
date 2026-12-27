import { defineStore } from 'pinia'
import { watch } from 'vue'

import { useAuthStore } from '@/features/auth/authStore'
import type { UserListItem, UserProfile } from '@/features/users/usersApi'
import { toApiError } from '@/shared/api/errors'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { createToggleStates } from '@/shared/toggleStates'
import { followUser, unfollowUser } from './followApi'

// 利用者ごとのフォローの状態を、ここにまとめる。
// 同じ人のボタンがいくつ出ていても、1か所で押せば全部そろう（profile.md 4.3）
export const useFollowStore = defineStore('follow', () => {
  const snackbar = useSnackbarStore()
  const usernames = new Map<number, string>() // API はユーザー名で呼ぶ

  const states = createToggleStates({
    async send(id, following) {
      const username = usernames.get(id)!
      const result = await (following ? followUser(username) : unfollowUser(username))
      return result.followerCount
    },
    onError(_id, error) {
      const { status, message } = toApiError(error)
      snackbar.show(status === null || status >= 500 ? 'フォローに失敗しました' : message)
    },
  })

  // ログアウト・期限切れ・別の人のログインで、必ず空にする
  const auth = useAuthStore()
  watch(
    () => auth.user?.id,
    () => {
      states.clear()
      usernames.clear()
    },
    { flush: 'sync' },
  )

  function isFollowing(user: UserListItem): boolean {
    return states.isOn(user.id, user.following)
  }

  // 相手のフォロワー数。押した直後は、返事を待たずに ＋1・−1 する
  function followerCount(profile: UserProfile): number {
    return states.count(profile.id, profile.followerCount)
  }

  function set(user: UserListItem, following: boolean) {
    usernames.set(user.id, user.username)
    states.set(user.id, { on: user.following, count: null }, following)
  }

  // 画面が新しく読んだ値で上書きする
  function learn(users: (UserListItem | UserProfile)[], since: number) {
    states.learn(
      users.map((user) => ({
        id: user.id,
        on: user.following,
        count: 'followerCount' in user ? user.followerCount : null,
      })),
      since,
    )
  }

  return { isFollowing, followerCount, set, mark: states.mark, learn }
})
