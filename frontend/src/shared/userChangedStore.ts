import { defineStore } from 'pinia'
import { ref, watch } from 'vue'

import { useAuthStore } from '@/features/auth/authStore'

// 別のタブで別の人に切り替わっていた知らせの文（screen-design.md 3.4）。空なら出さない。表示は AppLayout がする
export const useUserChangedStore = defineStore('userChanged', () => {
  const message = ref('')

  function show(text: string) {
    message.value = text
  }

  const auth = useAuthStore()
  watch(
    () => auth.user?.id,
    () => (message.value = ''),
    { flush: 'sync' },
  )

  return { message, show }
})
