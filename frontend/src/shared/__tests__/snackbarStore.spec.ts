import { createPinia, setActivePinia } from 'pinia'
import { describe, expect, it } from 'vitest'

import { useAuthStore } from '@/features/auth/authStore'
import { useSnackbarStore } from '@/shared/snackbarStore'

const me = {
  id: 1,
  username: 'taro',
  displayName: 'たろう',
  email: 'taro@example.com',
  iconUrl: null,
}

describe('snackbarStore', () => {
  it('別の人に切り替わったら、前の人の通知をすぐ消す', () => {
    setActivePinia(createPinia())
    const auth = useAuthStore()
    const snackbar = useSnackbarStore()
    auth.user = me
    snackbar.show('投稿を削除しました')

    auth.user = { ...me, id: 2 }

    expect(snackbar.message).toBe('')
    expect(snackbar.visible).toBe(false)
  })

  it('同じ人のプロフィール更新では通知を消さない', () => {
    setActivePinia(createPinia())
    const auth = useAuthStore()
    const snackbar = useSnackbarStore()
    auth.user = me
    snackbar.show('投稿しました')

    auth.updateProfile({ ...me, displayName: '新しい名前' })

    expect(snackbar.message).toBe('投稿しました')
    expect(snackbar.visible).toBe(true)
  })
})
