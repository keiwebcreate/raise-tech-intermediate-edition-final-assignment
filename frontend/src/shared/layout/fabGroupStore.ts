import { defineStore } from 'pinia'
import { shallowRef, watch } from 'vue'

import { useAuthStore } from '@/features/auth/authStore'
import type { GroupOption } from '@/features/groups/groupsApi'

// スマホの「＋」の投稿先。グループのページが、管理者・メンバーのときだけ入れる。
// どの URL のものかも持つので、ほかの画面（設定など）では使わない
export const useFabGroupStore = defineStore('fabGroup', () => {
  const current = shallowRef<{ path: string; group: GroupOption } | null>(null)

  function set(path: string, group: GroupOption) {
    current.value = { path, group }
  }

  function clear() {
    current.value = null
  }

  // ログアウト・期限切れ・別の人のログインで、必ず空にする
  const auth = useAuthStore()
  watch(() => auth.user?.id, clear, { flush: 'sync' })

  return { current, set, clear }
})
