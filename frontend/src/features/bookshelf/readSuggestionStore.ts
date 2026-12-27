import { defineStore } from 'pinia'
import { shallowRef, watch } from 'vue'

import { useAuthStore } from '@/features/auth/authStore'
import type { BookshelfEntry } from './bookshelfApi'

// 読了にしたときの投稿のおすすめ（BK-05）。entry があるあいだ、確認の画面を出す。
// 記録のモーダルは閉じると消えるので、確認の画面は AppLayout に置き、ここで受け渡す
export const useReadSuggestionStore = defineStore('readSuggestion', () => {
  const entry = shallowRef<BookshelfEntry | null>(null)

  function suggest(saved: BookshelfEntry) {
    entry.value = saved
  }

  function clear() {
    entry.value = null
  }

  // ログアウト・期限切れ・別の人のログインで、必ず消す（前の人の感想を見せない）
  const auth = useAuthStore()
  watch(() => auth.user?.id, clear, { flush: 'sync' })

  return { entry, suggest, clear }
})
