import { defineStore } from 'pinia'
import { ref, watch } from 'vue'

import { useAuthStore } from '@/features/auth/authStore'

// 画面の下に少しの間だけ出る文言（screen-design.md 3.4）。表示は AppLayout がする
export const useSnackbarStore = defineStore('snackbar', () => {
  const message = ref('')
  const visible = ref(false)
  // 出した回数。表示の部品を作り直して、5秒を数え直すのに使う（同じ文が続いても変わるように、文は使わない）
  const shown = ref(0)

  function show(text: string) {
    shown.value += 1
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

  return { message, visible, shown, show }
})
