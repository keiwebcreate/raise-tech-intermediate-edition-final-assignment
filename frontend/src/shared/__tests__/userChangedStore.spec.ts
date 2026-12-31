import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'

import { useAuthStore } from '@/features/auth/authStore'

// 別のアカウントに切り替わった知らせの文を持つ店（#143）

const me = {
  id: 1,
  email: 'a@example.com',
  username: 'taro',
  displayName: 'たろう',
  iconUrl: null,
}
const MESSAGE = '別のアカウントに切り替わっています。ページを読み込み直してください'

// 未実装でも例ごとに失敗するように、例の中で読む
async function setup() {
  const modulePath = '../userChangedStore'
  const { useUserChangedStore } = await import(/* @vite-ignore */ modulePath)
  const auth = useAuthStore()
  auth.user = me
  return { auth, store: useUserChangedStore() }
}

describe('userChangedStore', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('初めは空で、show の文を持つ', async () => {
    const { store } = await setup()
    expect(store.message).toBe('')

    store.show(MESSAGE)

    expect(store.message).toBe(MESSAGE)
  })

  it.each([
    ['別の人に替わった', { ...me, id: 2 }],
    ['ログアウトした', null],
  ])('利用者の id が変わったら、すぐ空にする（%s）', async (_name, next) => {
    const { auth, store } = await setup()
    store.show(MESSAGE)

    auth.user = next

    expect(store.message).toBe('')
  })

  it('同じ人のプロフィールの変更では、文は残る', async () => {
    const { auth, store } = await setup()
    store.show(MESSAGE)

    auth.updateProfile({ ...me, displayName: '新しい名前' })

    expect(store.message).toBe(MESSAGE)
  })
})
