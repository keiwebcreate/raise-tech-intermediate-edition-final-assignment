import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { useAuthStore } from '@/features/auth/authStore'
import { useFabGroupStore } from '../fabGroupStore'
import { me } from '../../__tests__/mountScreen'
import { openGroup, approvalGroup } from '../../../features/posts/__tests__/postPlaceHelpers'

describe('fabGroupStore（スマホの投稿先）', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    useAuthStore().user = me
  })
  it('初めは空で、set で path と group を入れ替え、clear で空にする', () => {
    const store = useFabGroupStore()
    expect(store.current).toBeNull()
    store.set('/groups/5', openGroup)
    expect(store.current).toEqual({ path: '/groups/5', group: openGroup })
    store.set('/groups/8', approvalGroup)
    expect(store.current).toEqual({ path: '/groups/8', group: approvalGroup })
    store.clear()
    expect(store.current).toBeNull()
    store.clear()
    expect(store.current).toBeNull()
  })
  it.each(['logout', 'expire', 'change'] as const)('%s で前の人の投稿先を消す', (kind) => {
    const store = useFabGroupStore()
    store.set('/groups/5', openGroup)
    if (kind === 'logout') useAuthStore().user = null
    else if (kind === 'expire') useAuthStore().expire()
    else useAuthStore().user = { ...me, id: 2 }
    expect(store.current).toBeNull()
  })
  it('同じ人のプロフィールが替わるだけなら投稿先を残す', () => {
    const store = useFabGroupStore()
    store.set('/groups/5', openGroup)
    useAuthStore().user = { ...me, displayName: '新しい表示名' }
    expect(store.current).toEqual({ path: '/groups/5', group: openGroup })
  })
})
