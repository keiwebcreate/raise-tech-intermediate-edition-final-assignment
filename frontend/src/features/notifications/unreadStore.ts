import { defineStore } from 'pinia'
import { ref, watch } from 'vue'

import { useAuthStore } from '@/features/auth/authStore'
import { fetchUnreadCount } from './notificationsApi'

// 未読の通知の数（notification.md 4.1）。メニューのベルと、通知の画面で使う
export const useUnreadStore = defineStore('unread', () => {
  const count = ref(0)
  let asked = 0 // 聞いた回数。最後に聞いたものの返事だけを使う

  async function refresh() {
    asked += 1
    const current = asked
    try {
      const found = await fetchUnreadCount()
      if (current === asked) count.value = found
    } catch {
      // 何も出さない。今の数のままにして、次の機会にまた聞く
    }
  }

  // まだ届いていない返事は、消した数を戻さないように捨てる
  function clear() {
    asked += 1
    count.value = 0
  }

  const auth = useAuthStore()
  watch(() => auth.user?.id, clear, { flush: 'sync' })

  return { count, refresh, clear }
})
