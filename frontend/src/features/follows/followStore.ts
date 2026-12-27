import { defineStore } from 'pinia'
import { reactive, watch } from 'vue'

import { useAuthStore } from '@/features/auth/authStore'
import type { UserListItem, UserProfile } from '@/features/users/usersApi'
import { toApiError } from '@/shared/api/errors'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { followUser, unfollowUser } from './followApi'

type Entry = {
  following: boolean // 画面に出している状態（最後に押したとおり）
  saved: boolean // サーバーに届いている状態
  followerCount: number | null // この人のフォロワー数（分からなければ null）
  sending: boolean
  changedAt: number // 押した・返事が来た順番。これより前に読み始めた値では上書きしない
}

// 利用者ごとのフォローの状態を、ここにまとめる。
// 同じ人のボタンがいくつ出ていても、1か所で押せば全部そろう（profile.md 4.3）
export const useFollowStore = defineStore('follow', () => {
  const entries = reactive(new Map<number, Entry>())
  const snackbar = useSnackbarStore()
  let clock = 0
  let session = 0 // 空にするたびに増やし、前の人の返事を捨てる
  let clearedAt = 0 // 最後に空にした順番。これより前に読み始めた値は、前の人のもの

  // ログアウト・期限切れ・別の人のログインで、必ず空にする
  const auth = useAuthStore()
  watch(
    () => auth.user?.id,
    () => {
      session += 1
      clearedAt = ++clock
      entries.clear()
    },
    { flush: 'sync' },
  )

  function isFollowing(user: UserListItem): boolean {
    return entries.get(user.id)?.following ?? user.following
  }

  // 押した直後は、返事を待たずに ＋1・−1 する
  function followerCount(profile: UserProfile): number {
    const entry = entries.get(profile.id)
    if (!entry) return profile.followerCount
    const base = entry.followerCount ?? profile.followerCount
    return base + Number(entry.following) - Number(entry.saved)
  }

  function set(user: UserListItem, following: boolean) {
    if (!entries.has(user.id)) {
      entries.set(user.id, {
        following: user.following,
        saved: user.following,
        followerCount: null,
        sending: false,
        changedAt: 0,
      })
    }
    const entry = entries.get(user.id)!
    entry.following = following
    entry.changedAt = ++clock
    if (!entry.sending) void send(user.username, entry)
  }

  // 1人につき、送るのは1つずつ。返事のあとで押した状態と違っていたら、もう1回送る
  async function send(username: string, entry: Entry) {
    const current = session
    entry.sending = true
    try {
      while (entry.following !== entry.saved) {
        const wanted = entry.following
        const result = await (wanted ? followUser(username) : unfollowUser(username))
        if (current !== session) return
        entry.saved = wanted
        entry.followerCount = result.followerCount
        entry.changedAt = ++clock
      }
    } catch (error) {
      if (current !== session) return
      entry.following = entry.saved
      entry.changedAt = ++clock
      const { status, message } = toApiError(error)
      snackbar.show(status === null || status >= 500 ? 'フォローに失敗しました' : message)
    } finally {
      entry.sending = false
    }
  }

  // 画面が読み始める前に呼ぶ
  function mark(): number {
    return clock
  }

  // 画面が新しく読んだ値で上書きする。
  // 読み始めたあとに押された人・送っている最中の人は、古い値かもしれないので上書きしない
  function learn(users: (UserListItem | UserProfile)[], since: number) {
    if (since < clearedAt) return
    for (const user of users) {
      const entry = entries.get(user.id)
      if (entry && (entry.sending || entry.changedAt > since)) continue
      const count = 'followerCount' in user ? user.followerCount : (entry?.followerCount ?? null)
      entries.set(user.id, {
        following: user.following,
        saved: user.following,
        followerCount: count,
        sending: false,
        changedAt: entry?.changedAt ?? 0,
      })
    }
  }

  return { isFollowing, followerCount, set, mark, learn }
})
