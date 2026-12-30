import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'

import { useAuthStore } from '@/features/auth/authStore'
import { useComposerStore } from '@/features/posts/composerStore'
import { post } from './fixtures'
import { openGroup } from './postPlaceHelpers'
import { copyDraft } from '../../events/__tests__/copyFixtures'

const me = { id: 1, email: 'a@example.com', username: 'taro', displayName: 'T', iconUrl: null }

describe('composerStore（M-01 の開け閉め）', () => {
  describe('複製の下書き（EV-10）', () => {
    it('event と dropped を渡し、閉じて次に開くと消える', () => {
      const composer = useComposerStore()
      const draft = copyDraft()
      composer.openNew(draft)
      expect(composer.target).toEqual({ mode: 'create', ...draft })
      composer.close()
      expect(composer.target).toBeNull()
      composer.openNew()
      expect(composer.target).toEqual({ mode: 'create' })
    })
    it.each(['user', 'logout', 'expire'] as const)('%s で URL と案内も消える', (change) => {
      const composer = useComposerStore()
      composer.openNew(copyDraft())
      if (change === 'user') useAuthStore().user = { ...me, id: 2 }
      if (change === 'logout') useAuthStore().user = null
      if (change === 'expire') useAuthStore().expire()
      expect(composer.target).toBeNull()
    })
  })
  it.each(['normal', 'event'] as const)(
    'kind=%s と group を一緒に渡し、次に開くと両方消える',
    (kind) => {
      const composer = useComposerStore()
      composer.openNew({ kind, group: openGroup })
      expect(composer.target).toEqual({ mode: 'create', kind, group: openGroup })
      composer.close()
      composer.openNew()
      expect(composer.target).toEqual({ mode: 'create' })
    },
  )
  it.each([null, 2])('kind と group 付きの下書きも、人が %s に替われば消える', (id) => {
    const composer = useComposerStore()
    composer.openNew({ kind: 'event', group: openGroup })
    useAuthStore().user = id === null ? null : { ...me, id }
    expect(composer.target).toBeNull()
  })
  beforeEach(() => {
    setActivePinia(createPinia())
    useAuthStore().user = me
  })

  it('新しく作る・直すで開き、閉じると空になる', () => {
    const composer = useComposerStore()
    expect(composer.target).toBeNull()

    composer.openNew()
    expect(composer.target).toEqual({ mode: 'create' })

    const target = post()
    composer.openEdit(target)
    expect(composer.target).toEqual({ mode: 'edit', post: target })

    composer.close()
    expect(composer.target).toBeNull()
  })

  // 前の人の下書きを、次の人に見せない
  it.each([
    ['ログアウト', () => (useAuthStore().user = null)],
    ['期限切れ', () => useAuthStore().expire()],
    ['別の人のログイン', () => (useAuthStore().user = { ...me, id: 2 })],
  ])('%sで、閉じて空にする', (_name, change) => {
    const composer = useComposerStore()
    composer.openEdit(post())

    change()

    expect(composer.target).toBeNull()
  })

  it('同じ人の情報が入れ直されただけでは、閉じない', () => {
    const composer = useComposerStore()
    composer.openNew()

    useAuthStore().user = { ...me }

    expect(composer.target).not.toBeNull()
  })

  it('group を下書きに渡し、閉じてふつうに開くと外から始まる', () => {
    const composer = useComposerStore()
    composer.openNew({ group: openGroup })
    expect(composer.target).toEqual({ mode: 'create', group: openGroup })
    composer.close()
    composer.openNew()
    expect(composer.target).toEqual({ mode: 'create' })
  })
})
