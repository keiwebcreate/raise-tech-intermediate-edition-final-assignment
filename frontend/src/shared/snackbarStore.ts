import { defineStore } from 'pinia'
import { ref, watch } from 'vue'

import { useAuthStore } from '@/features/auth/authStore'

// 画面の下に少しの間だけ出る文言（screen-design.md 3.4）。表示は AppLayout がする
export const useSnackbarStore = defineStore('snackbar', () => {
  const message = ref('')
  const visible = ref(false)

  function show(text: string) {
    message.value = text
    visible.value = true
  }

  const auth = useAuthStore()
  watch(
    () => auth.user?.id,
    () => {
      message.value = ''
      visible.value = false
    },
    { flush: 'sync' },
  )

  return { message, visible, show }
})
