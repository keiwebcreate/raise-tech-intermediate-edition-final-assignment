import { defineStore } from 'pinia'
import { shallowRef, watch } from 'vue'

import { useAuthStore } from '@/features/auth/authStore'
import type { Post } from './postsApi'

// M-01（投稿・編集）の開け閉め。target があるあいだ開く
export type ComposerTarget = { mode: 'create' } | { mode: 'edit'; post: Post }

export const useComposerStore = defineStore('composer', () => {
  const target = shallowRef<ComposerTarget | null>(null)

  function openNew() {
    target.value = { mode: 'create' }
  }

  function openEdit(post: Post) {
    target.value = { mode: 'edit', post }
  }

  function close() {
    target.value = null
  }

  // ログアウト・期限切れ・別の人のログインで、必ず空にする（前の人の下書きを見せない）
  const auth = useAuthStore()
  watch(() => auth.user?.id, close, { flush: 'sync' })

  return { target, openNew, openEdit, close }
})
