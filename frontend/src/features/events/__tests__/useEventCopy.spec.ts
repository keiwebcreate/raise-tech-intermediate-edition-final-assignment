import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { useAuthStore } from '@/features/auth/authStore'
import { useComposerStore } from '@/features/posts/composerStore'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { ApiError } from '@/shared/api/errors'
import { useEventCopy } from '../useEventCopy'
import { fetchEventCopy } from '../eventsApi'
import { copyFields, copySource, COPY_MESSAGE, type CopyFixture } from './copyFixtures'
import { collectPostEvents, mountPart } from '../../posts/__tests__/mountPosts'
import { approvalGroup, deferred, openGroup } from '../../posts/__tests__/postPlaceHelpers'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'

vi.mock('../eventsApi', () => ({ fetchEventCopy: vi.fn<(id: number) => Promise<CopyFixture>>() }))

describe('useEventCopy（EV-10）', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    stubBrowserForVuetify()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  async function setup() {
    let copying!: ReturnType<typeof useEventCopy>
    const onOpen = vi.fn<(postId: number) => void>()
    const collected = collectPostEvents()
    const Host = defineComponent(() => {
      copying = useEventCopy({ onOpen })
      return () => h('div')
    })
    const mounted = await mountPart(Host)
    onTestFinished(() => collected.scope.stop())
    return {
      ...mounted,
      copying,
      onOpen,
      events: collected.events,
      composer: useComposerStore(mounted.pinia),
      snackbar: useSnackbarStore(mounted.pinia),
      auth: useAuthStore(mounted.pinia),
    }
  }

  it.each([
    copySource(),
    copySource({ locationType: 'venue', venue: '渋谷のカフェ', onlineUrl: null }),
    copySource({ book: null }),
    copySource({ group: openGroup }),
    copySource({ group: approvalGroup, groupPostable: false }),
  ])('成功：$locationType / $group.name / $groupPostable の全項目を渡す', async (source) => {
    vi.mocked(fetchEventCopy).mockResolvedValue(source)
    const { copying, composer, onOpen, events, snackbar } = await setup()
    await copying.copy(92)
    expect(composer.target).toEqual({
      mode: 'create',
      kind: 'event',
      content: source.content,
      event: copyFields({
        locationType: source.locationType,
        venue: source.venue ?? '',
        onlineUrl: source.onlineUrl ?? '',
      }),
      ...(source.book ? { book: source.book } : {}),
      ...(source.group && source.groupPostable ? { group: source.group } : {}),
      ...(!source.groupPostable
        ? { dropped: { id: source.group!.id, from: source.group!.name, message: COPY_MESSAGE } }
        : {}),
    })
    expect(onOpen).toHaveBeenCalledExactlyOnceWith(92)
    expect(fetchEventCopy).toHaveBeenCalledExactlyOnceWith(92)
    expect(copying.copyingId.value).toBeNull()
    expect(events).toEqual([])
    expect(snackbar.visible).toBe(false)
  })

  it.each([
    [
      new ApiError(404, 'POST_NOT_FOUND', 'この投稿は見つかりません'),
      'この投稿は見つかりません',
      true,
    ],
    [
      new ApiError(
        409,
        'USER_CHANGED',
        '別のアカウントに切り替わっています。ページを読み込み直してください',
      ),
      '別のアカウントに切り替わっています。ページを読み込み直してください',
      false,
    ],
    [new ApiError(500, 'INTERNAL_ERROR', '内部の文'), '読み込みに失敗しました', false],
    [new Error('offline'), '読み込みに失敗しました', false],
    [new ApiError(502, 'UNKNOWN', '中継'), '読み込みに失敗しました', false],
    [new ApiError(401, 'UNAUTHENTICATED', '認証が必要です'), '', false],
  ] as const)('失敗：$0.code では文言・削除・呼出回数を守る', async (error, message, deleted) => {
    vi.mocked(fetchEventCopy).mockRejectedValue(error)
    const { copying, composer, snackbar, events, onOpen } = await setup()
    await expect(copying.copy(92)).resolves.toBeUndefined()
    expect(composer.target).toBeNull()
    expect(snackbar.message).toBe(message)
    expect(snackbar.visible).toBe(message !== '')
    expect(events).toEqual(deleted ? [{ type: 'deleted', id: 92 }] : [])
    expect(copying.copyingId.value).toBeNull()
    expect(fetchEventCopy).toHaveBeenCalledExactlyOnceWith(92)
    expect(onOpen).not.toHaveBeenCalled()
  })

  it('待つ間の二重押しは1回。読み込み中の id を示し、開いたあとは読まない', async () => {
    const pending = deferred<CopyFixture>()
    vi.mocked(fetchEventCopy).mockReturnValue(pending.promise)
    const { copying, composer } = await setup()
    const first = copying.copy(92)
    expect(copying.copyingId.value).toBe(92)
    await copying.copy(93)
    expect(composer.target).toBeNull()
    expect(fetchEventCopy).toHaveBeenCalledTimes(1)
    pending.resolve(copySource())
    await first
    await copying.copy(94)
    expect(fetchEventCopy).toHaveBeenCalledTimes(1)
  })

  it.each(['unmount', 'user', 'cancel', 'other-composer'] as const)(
    '%s 後は遅い成功も失敗も使わない',
    async (change) => {
      for (const success of [true, false]) {
        const pending = deferred<CopyFixture>()
        vi.mocked(fetchEventCopy).mockReturnValue(pending.promise)
        const { copying, composer, wrapper, auth, events, snackbar, onOpen } = await setup()
        const request = copying.copy(92)
        if (change === 'unmount') wrapper.unmount()
        if (change === 'cancel') copying.cancel()
        if (change === 'user') auth.user = { ...auth.user!, id: 999 }
        if (change === 'other-composer') composer.openNew({ content: 'ほかの書きかけ' })
        expect(copying.copyingId.value).toBe(change === 'other-composer' ? 92 : null)
        const target = composer.target
        if (success) pending.resolve(copySource())
        else pending.reject(new ApiError(404, 'POST_NOT_FOUND', 'この投稿は見つかりません'))
        await request
        await flushPromises()
        expect(copying.copyingId.value).toBeNull()
        expect(composer.target).toEqual(target)
        expect(snackbar.visible).toBe(false)
        expect(events).toEqual([])
        expect(onOpen).not.toHaveBeenCalled()
        wrapper.unmount()
      }
    },
  )

  it('最初から M-01 が開いていれば読み始めない', async () => {
    const { copying, composer } = await setup()
    composer.openNew({ content: '書きかけ' })
    await copying.copy(92)
    expect(fetchEventCopy).not.toHaveBeenCalled()
    expect(composer.target).toEqual({ mode: 'create', content: '書きかけ' })
  })

  it('通信失敗のあと、利用者が押し直せる', async () => {
    vi.mocked(fetchEventCopy)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(copySource())
    const { copying, composer } = await setup()
    await copying.copy(92)
    expect(fetchEventCopy).toHaveBeenCalledTimes(1)
    await copying.copy(92)
    expect(fetchEventCopy).toHaveBeenCalledTimes(2)
    expect(composer.target).toMatchObject({ mode: 'create', kind: 'event' })
  })
})
