import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import MyEventsPage from '../MyEventsPage.vue'
import MyEventCard from '../MyEventCard.vue'
import * as eventsApi from '../eventsApi'
import type { Post } from '@/features/posts/postsApi'
import { emitPostEvent } from '@/features/posts/postEvents'
import { ApiError } from '@/shared/api/errors'
import InfiniteScroll from '@/shared/InfiniteScroll.vue'
import type { CursorPage } from '@/shared/useCursorList'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { body, click, mountScreen } from '../../../shared/__tests__/mountScreen'
import { eventDetail, eventSummary } from './fixtures'
import { deferred, eventPage, eventPost } from './myEventsFixtures'
import { post } from '../../posts/__tests__/fixtures'
import { useComposerStore } from '@/features/posts/composerStore'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { copySource, copyFields, type CopyFixture } from './copyFixtures'
import { book } from '../../books/__tests__/fixtures'

vi.mock('../eventsApi', async (original) => ({
  ...(await original<typeof import('../eventsApi')>()),
  fetchMyEvents:
    vi.fn<
      (tab: 'upcoming' | 'hosting' | 'past', cursor: string | null) => Promise<CursorPage<Post>>
    >(),
  cancelParticipation: vi.fn<(postId: number) => Promise<eventsApi.EventDetail>>(),
  fetchEventCopy: vi.fn<(postId: number) => Promise<CopyFixture>>(),
}))

const tabs = [
  ['upcoming', '参加予定', '参加予定のイベントはありません'],
  ['hosting', '開いたイベント', '開いたイベントはありません'],
  ['past', '終わったイベント', '終わったイベントはありません'],
] as const
const mine = eventPost({ id: 99 })
const titles = () =>
  body()
    .findAll('[data-test="event-title"]')
    .map((node) => node.text())
const offline = new ApiError(null, 'NETWORK_ERROR', '通信に失敗しました')

async function emit(event: Parameters<typeof emitPostEvent>[0]) {
  emitPostEvent(event)
  await flushPromises()
}

describe('MyEventsPage（S-15）', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    stubBrowserForVuetify()
    vi.mocked(eventsApi.fetchMyEvents).mockResolvedValue(eventPage([mine]))
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  describe('複製', () => {
    const hosted = (id = 92) => eventPost({ id, event: eventSummary({ myRole: 'host' }) })
    async function setupCopy(tab = 'hosting') {
      vi.mocked(eventsApi.fetchMyEvents).mockResolvedValue(eventPage([hosted(), hosted(93)]))
      const mounted = await mountScreen(`/events?tab=${tab}`)
      return { ...mounted, composer: useComposerStore(mounted.pinia) }
    }

    it.each(['hosting', 'past'])('%s の混在した一覧は開催者だけに複製を出す', async (tab) => {
      vi.mocked(eventsApi.fetchMyEvents).mockResolvedValue(
        eventPage([
          hosted(),
          eventPost({ id: 93 }),
          eventPost({ id: 94, event: eventSummary({ myRole: 'waiting' }) }),
        ]),
      )
      await mountScreen(`/events?tab=${tab}`)
      expect(
        body()
          .findAll('[data-test="copy-event"]')
          .map((node) => node.attributes('id')),
      ).toEqual(['copy-event-92'])
    })

    it('押したカードだけ読み込み中にして、複製元を下書きへ渡す', async () => {
      const pending = deferred<CopyFixture>()
      vi.mocked(eventsApi.fetchEventCopy).mockReturnValue(pending.promise)
      const { composer, router } = await setupCopy()
      await click('#copy-event-92')
      expect(body().get('#copy-event-92').classes()).toContain('v-btn--loading')
      expect(body().get('#copy-event-93').classes()).not.toContain('v-btn--loading')
      expect(composer.target).toBeNull()
      pending.resolve(copySource())
      await flushPromises()
      expect(composer.target).toEqual({
        mode: 'create',
        kind: 'event',
        content: '写した説明',
        book,
        event: copyFields(),
      })
      expect(eventsApi.fetchEventCopy).toHaveBeenCalledExactlyOnceWith(92)
      expect(router.currentRoute.value.fullPath).toBe('/events?tab=hosting')
    })

    it.each([true, false])(
      'タブを替えると古い返事（成功=%s）で開かず、文言も出ない',
      async (success) => {
        const pending = deferred<CopyFixture>()
        vi.mocked(eventsApi.fetchEventCopy).mockReturnValue(pending.promise)
        const { composer, pinia } = await setupCopy()
        await click('#copy-event-92')
        await click('#events-tab-past')
        if (success) pending.resolve(copySource())
        else pending.reject(new ApiError(404, 'POST_NOT_FOUND', 'この投稿は見つかりません'))
        await flushPromises()
        expect(composer.target).toBeNull()
        expect(useSnackbarStore(pinia).visible).toBe(false)
        expect(body().get('#copy-event-92').classes()).not.toContain('v-btn--loading')
      },
    )

    it.each([
      { tab: 'hosting', created: false, elsewhere: false, panel: false },
      { tab: 'hosting', created: true, elsewhere: false, panel: true },
      { tab: 'past', created: true, elsewhere: false, panel: false },
      { tab: 'hosting', created: false, elsewhere: true, panel: false },
      { tab: 'hosting', created: true, elsewhere: true, panel: true },
    ])(
      '$tab created=$created elsewhere=$elsewhere でフォーカスを戻す',
      async ({ tab, created, elsewhere, panel }) => {
        vi.mocked(eventsApi.fetchEventCopy).mockResolvedValue(copySource())
        const { composer } = await setupCopy(tab)
        await click('#copy-event-92')
        expect(composer.target).not.toBeNull()
        const other = document.createElement('input')
        document.body.append(other)
        if (elsewhere) other.focus()
        else (document.activeElement as HTMLElement | null)?.blur()
        if (created) {
          vi.mocked(eventsApi.fetchMyEvents).mockReturnValue(new Promise(() => {}))
          await emit({ type: 'created', post: hosted(94) })
        }
        composer.close()
        await flushPromises()
        expect(document.activeElement).toBe(
          elsewhere ? other : body().get(panel ? '#events-tabpanel' : '#copy-event-92').element,
        )
      },
    )

    it.each([404, 409])(
      '%s：404はカードを外してパネルへ、409は文言だけで再読込しない',
      async (status) => {
        vi.mocked(eventsApi.fetchEventCopy).mockRejectedValue(
          new ApiError(
            status,
            status === 404 ? 'POST_NOT_FOUND' : 'USER_CHANGED',
            status === 404
              ? 'この投稿は見つかりません'
              : '別のアカウントに切り替わっています。ページを読み込み直してください',
          ),
        )
        const { composer, pinia } = await setupCopy()
        ;(body().get('#copy-event-92').element as HTMLElement).focus()
        await click('#copy-event-92')
        expect(composer.target).toBeNull()
        expect(body().find('#copy-event-92').exists()).toBe(status !== 404)
        expect(useSnackbarStore(pinia).message).toBe(
          status === 404
            ? 'この投稿は見つかりません'
            : '別のアカウントに切り替わっています。ページを読み込み直してください',
        )
        expect(eventsApi.fetchMyEvents).toHaveBeenCalledExactlyOnceWith('hosting', null)
        expect(document.activeElement).toBe(
          body().get(status === 404 ? '#events-tabpanel' : '#copy-event-92').element,
        )
      },
    )
  })

  it.each(tabs)('%s を URL から開き、見出し・関連付け・API・ボタンを出す', async (tab, label) => {
    const { wrapper, router } = await mountScreen(`/events?tab=${tab}`)
    expect(wrapper.findComponent(MyEventsPage).exists()).toBe(true)
    expect(router.currentRoute.value.name).toBe('events')
    expect(router.currentRoute.value.meta.title).toBe('自分のイベント')
    expect(body().get(`#events-tab-${tab}`).text()).toBe(label)
    expect(body().get(`#events-tab-${tab}`).attributes('aria-selected')).toBe('true')
    expect(
      body()
        .findAll('[role="tab"]')
        .map((node) => node.text()),
    ).toEqual(tabs.map((row) => row[1]))
    const panel = body().get('#events-tabpanel')
    expect(panel.attributes('role')).toBe('tabpanel')
    expect(panel.attributes('tabindex')).toBe('-1')
    expect(panel.attributes('aria-labelledby')).toBe(`events-tab-${tab}`)
    expect(body().get(`#events-tab-${tab}`).attributes('aria-controls')).toBe('events-tabpanel')
    expect(eventsApi.fetchMyEvents).toHaveBeenCalledExactlyOnceWith(tab, null)
    expect(titles()).toEqual(['1月の読書会'])
    expect(body().find('[data-test="event-action"]').exists()).toBe(tab === 'upcoming')
  })

  it.each(['/events', '/events?tab=unknown', '/events?tab=hosting&tab=past'])(
    '%s は参加予定',
    async (path) => {
      await mountScreen(path)
      expect(body().get('#events-tab-upcoming').attributes('aria-selected')).toBe('true')
      expect(eventsApi.fetchMyEvents).toHaveBeenCalledExactlyOnceWith('upcoming', null)
    },
  )

  it('タブの切り替えは replace を使い、戻るたびに読み直す', async () => {
    const { router } = await mountScreen('/events')
    const push = vi.spyOn(router, 'push')
    const replace = vi.spyOn(router, 'replace')
    await click('#events-tab-hosting')
    expect(router.currentRoute.value.fullPath).toBe('/events?tab=hosting')
    await click('#events-tab-past')
    await click('#events-tab-upcoming')
    expect(replace).toHaveBeenCalledTimes(3)
    expect(push).not.toHaveBeenCalled()
    expect(vi.mocked(eventsApi.fetchMyEvents).mock.calls).toEqual([
      ['upcoming', null],
      ['hosting', null],
      ['past', null],
      ['upcoming', null],
    ])
  })

  it('ほかの画面へ移る途中の query で参加予定を読み始めない', async () => {
    const { router } = await mountScreen('/events?tab=hosting')
    vi.mocked(eventsApi.fetchMyEvents).mockClear()
    await router.push('/search?tab=books')
    await flushPromises()
    expect(eventsApi.fetchMyEvents).not.toHaveBeenCalled()
  })

  it.each(['old-success', 'old-failure'] as const)(
    '速いタブ切り替えで %s を採用しない',
    async (reply) => {
      const old = deferred<CursorPage<Post>>()
      const current = deferred<CursorPage<Post>>()
      vi.mocked(eventsApi.fetchMyEvents)
        .mockReturnValueOnce(old.promise)
        .mockReturnValueOnce(current.promise)
      await mountScreen('/events')
      await click('#events-tab-past')
      current.resolve(eventPage([eventPost({ event: eventSummary({ title: '今のタブ' }) })]))
      await flushPromises()
      if (reply === 'old-success')
        old.resolve(eventPage([eventPost({ event: eventSummary({ title: '古いタブ' }) })]))
      else old.reject(offline)
      await flushPromises()
      expect(titles()).toEqual(['今のタブ'])
      expect(body().text()).not.toContain('読み込みに失敗しました')
    },
  )

  it.each(tabs)('%s が0件の文は、続きがない場合だけ', async (tab, _label, empty) => {
    vi.mocked(eventsApi.fetchMyEvents).mockResolvedValue(eventPage())
    await mountScreen(`/events?tab=${tab}`)
    expect(body().text()).toContain(empty)
  })

  it('参加予定→開いたイベント→参加予定でも、最初の参加予定の返事を使わない', async () => {
    const first = deferred<CursorPage<Post>>()
    const middle = deferred<CursorPage<Post>>()
    const latest = deferred<CursorPage<Post>>()
    vi.mocked(eventsApi.fetchMyEvents)
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(middle.promise)
      .mockReturnValueOnce(latest.promise)
    await mountScreen('/events')
    await click('#events-tab-hosting')
    await click('#events-tab-upcoming')
    latest.resolve(eventPage([eventPost({ event: eventSummary({ title: '最新の参加予定' }) })]))
    await flushPromises()
    first.resolve(eventPage([eventPost({ event: eventSummary({ title: '古い参加予定' }) })]))
    middle.resolve(eventPage([eventPost({ event: eventSummary({ title: '開いたイベント' }) })]))
    await flushPromises()
    expect(titles()).toEqual(['最新の参加予定'])
    expect(eventsApi.fetchMyEvents).toHaveBeenCalledTimes(3)
  })

  it('0件でも続きがあるなら空の文を出さず、次の目印で読む', async () => {
    vi.mocked(eventsApi.fetchMyEvents)
      .mockResolvedValueOnce(eventPage([], 'next'))
      .mockResolvedValueOnce(eventPage([mine]))
    const { wrapper } = await mountScreen('/events')
    expect(body().text()).not.toContain(tabs[0][2])
    wrapper.getComponent(InfiniteScroll).vm.$emit('load')
    await flushPromises()
    expect(eventsApi.fetchMyEvents).toHaveBeenLastCalledWith('upcoming', 'next')
    expect(titles()).toEqual(['1月の読書会'])
  })

  it('最初の返事を待つ間は読み込み中で、空の文を出さない', async () => {
    const pending = deferred<CursorPage<Post>>()
    vi.mocked(eventsApi.fetchMyEvents).mockReturnValue(pending.promise)
    await mountScreen('/events')
    expect(body().find('[aria-label="読み込み中"]').exists()).toBe(true)
    expect(body().text()).not.toContain(tabs[0][2])
    pending.resolve(eventPage())
    await flushPromises()
    expect(body().text()).toContain(tabs[0][2])
  })

  it('最初の失敗の文とボタンから、今のタブを読み直せる', async () => {
    vi.mocked(eventsApi.fetchMyEvents).mockRejectedValueOnce(offline)
    await mountScreen('/events?tab=hosting')
    expect(body().get('[role="alert"]').text()).toBe('読み込みに失敗しました')
    expect(body().get('[data-test="reload-events"]').text()).toBe('もう一度読み込む')
    await click('[data-test="reload-events"]')
    expect(eventsApi.fetchMyEvents).toHaveBeenLastCalledWith('hosting', null)
    expect(titles()).toEqual(['1月の読書会'])
  })

  it('続きの重なりは今の値と順を残して除く', async () => {
    vi.mocked(eventsApi.fetchMyEvents)
      .mockResolvedValueOnce(eventPage([mine], 'next'))
      .mockResolvedValueOnce(
        eventPage([
          eventPost({ id: 99, event: eventSummary({ title: '重なった値' }) }),
          eventPost({ id: 100, event: eventSummary({ title: '続き' }) }),
        ]),
      )
    const { wrapper } = await mountScreen('/events')
    wrapper.getComponent(InfiniteScroll).vm.$emit('load')
    await flushPromises()
    expect(titles()).toEqual(['1月の読書会', '続き'])
  })

  it('続きの失敗はカードを残し、同じ目印でやり直せる', async () => {
    vi.mocked(eventsApi.fetchMyEvents)
      .mockResolvedValueOnce(eventPage([mine], 'next'))
      .mockRejectedValueOnce(offline)
      .mockResolvedValueOnce(
        eventPage([eventPost({ id: 100, event: eventSummary({ title: '続き' }) })]),
      )
    const { wrapper } = await mountScreen('/events')
    const more = wrapper.getComponent(InfiniteScroll)
    more.vm.$emit('load')
    await flushPromises()
    expect(titles()).toEqual(['1月の読書会'])
    expect(body().text()).toContain('読み込みに失敗しました')
    await more.get('button').trigger('click')
    await flushPromises()
    expect(eventsApi.fetchMyEvents).toHaveBeenLastCalledWith('upcoming', 'next')
    expect(titles()).toEqual(['1月の読書会', '続き'])
  })

  it.each(['participating', 'waiting'] as const)(
    '%s の取り消し成功で1件だけ外す',
    async (myRole) => {
      vi.mocked(eventsApi.fetchMyEvents).mockResolvedValue(
        eventPage([
          eventPost({ id: 99, event: eventSummary({ myRole }) }),
          eventPost({ id: 100, event: eventSummary({ title: '残るイベント' }) }),
        ]),
      )
      vi.mocked(eventsApi.cancelParticipation).mockResolvedValue(eventDetail())
      await mountScreen('/events')
      await click('[data-test="event-action"]')
      body().get<HTMLButtonElement>('[data-test="confirm"]').element.focus()
      await click('[data-test="confirm"]')
      expect(eventsApi.cancelParticipation).toHaveBeenCalledWith(99)
      expect(titles()).toEqual(['残るイベント'])
      expect(eventsApi.fetchMyEvents).toHaveBeenCalledTimes(1)
      expect(document.activeElement).toBe(body().get('#events-tabpanel').element)
    },
  )

  it.each(['card', 'elsewhere'] as const)(
    '取り消しでカードが消えたあとのフォーカス（%s）',
    async (position) => {
      const { wrapper } = await mountScreen('/events')
      body().get<HTMLButtonElement>('[data-test="event-action"]').element.focus()
      const other = document.createElement('button')
      other.textContent = '別の操作'
      document.body.append(other)
      if (position === 'elsewhere') other.focus()
      const focus = vi.spyOn(body().get<HTMLElement>('#events-tabpanel').element, 'focus')
      focus.mockClear()
      // 親の役割だけを見る。ダイアログ内からの復帰は上の実際の取り消しでも確かめる。
      wrapper.getComponent(MyEventCard).vm.$emit('canceled', eventDetail())
      await flushPromises()
      expect(titles()).toEqual([])
      expect(document.activeElement).toBe(
        position === 'elsewhere' ? other : body().get('#events-tabpanel').element,
      )
      expect(focus.mock.calls).toEqual(position === 'card' ? [[{ preventScroll: true }]] : [])
    },
  )

  it.each([
    [404, 'POST_NOT_FOUND', 'この投稿は見つかりません', 'remove'],
    [
      409,
      'USER_CHANGED',
      '別のアカウントに切り替わっています。ページを読み込み直してください',
      'keep',
    ],
    [409, 'EVENT_STARTED', '開始したイベントは取り消し・変更できません', 'reload'],
    [422, 'VALIDATION_ERROR', '取り消せません', 'reload'],
    [500, 'INTERNAL_ERROR', '内部エラー', 'reload'],
    [503, 'UNAVAILABLE', '内部エラー', 'reload'],
    [null, 'NETWORK_ERROR', '通信エラー', 'reload'],
  ] as const)('取り消しの %s %s は %s', async (status, code, message, operation) => {
    vi.mocked(eventsApi.cancelParticipation).mockRejectedValue(new ApiError(status, code, message))
    await mountScreen('/events')
    await click('[data-test="event-action"]')
    await click('[data-test="confirm"]')
    expect(eventsApi.fetchMyEvents).toHaveBeenCalledTimes(operation === 'reload' ? 2 : 1)
    expect(titles()).toEqual(operation === 'remove' ? [] : ['1月の読書会'])
  })

  describe('取り消し失敗後のフォーカス', () => {
    const failures = [
      [409, 'EVENT_CANCELED'],
      [422, 'VALIDATION_ERROR'],
      [500, 'INTERNAL_ERROR'],
      [null, 'NETWORK_ERROR'],
    ] as const

    it.each(
      failures.flatMap(([status, code]) =>
        (['lost', 'elsewhere'] as const).map((position) => ({ status, code, position })),
      ),
    )(
      '$code / $position：読み直しの返事より先にフォーカスを保つ',
      async ({ status, code, position }) => {
        const cancellation = deferred<eventsApi.EventDetail>()
        const reload = deferred<CursorPage<Post>>()
        vi.mocked(eventsApi.cancelParticipation).mockReturnValueOnce(cancellation.promise)
        vi.mocked(eventsApi.fetchMyEvents)
          .mockResolvedValueOnce(eventPage([mine]))
          .mockReturnValueOnce(reload.promise)
        await mountScreen('/events')
        const panel = body().get<HTMLElement>('#events-tabpanel').element
        const focus = vi.spyOn(panel, 'focus')
        await click('[data-test="event-action"]')
        body().get<HTMLButtonElement>('[data-test="confirm"]').element.focus()
        await click('[data-test="confirm"]')
        const other = document.createElement('button')
        other.textContent = '別の操作'
        document.body.append(other)
        if (position === 'elsewhere') other.focus()

        cancellation.reject(new ApiError(status, code, '取り消せません'))
        await flushPromises()

        expect(eventsApi.fetchMyEvents).toHaveBeenNthCalledWith(2, 'upcoming', null)
        expect(body().find('[data-test="event-action"]').exists()).toBe(false)
        expect(body().find('[aria-label="読み込み中"]').exists()).toBe(true)
        expect(document.activeElement).toBe(position === 'lost' ? panel : other)
        expect(focus.mock.calls).toEqual(position === 'lost' ? [[{ preventScroll: true }]] : [])

        reload.resolve(eventPage())
        await flushPromises()
      },
    )

    it('USER_CHANGED は読み直さず、タブの中身にフォーカスを移さない', async () => {
      vi.mocked(eventsApi.cancelParticipation).mockRejectedValueOnce(
        new ApiError(409, 'USER_CHANGED', '別のアカウントに切り替わっています'),
      )
      await mountScreen('/events')
      const panel = body().get<HTMLElement>('#events-tabpanel').element
      const focus = vi.spyOn(panel, 'focus')
      await click('[data-test="event-action"]')
      body().get<HTMLButtonElement>('[data-test="confirm"]').element.focus()
      await click('[data-test="confirm"]')
      expect(eventsApi.fetchMyEvents).toHaveBeenCalledExactlyOnceWith('upcoming', null)
      expect(titles()).toEqual(['1月の読書会'])
      expect(focus).not.toHaveBeenCalled()
      expect(document.activeElement).not.toBe(panel)
    })

    it.each(['card', 'elsewhere'] as const)(
      '404 で消えたあとのフォーカス（%s）',
      async (position) => {
        const cancellation = deferred<eventsApi.EventDetail>()
        vi.mocked(eventsApi.cancelParticipation).mockReturnValueOnce(cancellation.promise)
        await mountScreen('/events')
        const panel = body().get<HTMLElement>('#events-tabpanel').element
        const focus = vi.spyOn(panel, 'focus')
        await click('[data-test="event-action"]')
        body().get<HTMLButtonElement>('[data-test="confirm"]').element.focus()
        await click('[data-test="confirm"]')
        const other = document.createElement('button')
        other.textContent = '別の操作'
        document.body.append(other)
        if (position === 'elsewhere') other.focus()
        cancellation.reject(new ApiError(404, 'POST_NOT_FOUND', 'この投稿は見つかりません'))
        await flushPromises()
        expect(titles()).toEqual([])
        expect(eventsApi.fetchMyEvents).toHaveBeenCalledTimes(1)
        expect(document.activeElement).toBe(position === 'card' ? panel : other)
        expect(focus.mock.calls).toEqual(position === 'card' ? [[{ preventScroll: true }]] : [])
      },
    )
  })

  it.each(tabs)('%s の created は開いたイベントのときだけ読み直す', async (tab) => {
    await mountScreen(`/events?tab=${tab}`)
    await emit({ type: 'created', post: eventPost({ id: 100 }) })
    expect(eventsApi.fetchMyEvents).toHaveBeenCalledTimes(tab === 'hosting' ? 2 : 1)
    expect(eventsApi.fetchMyEvents).toHaveBeenLastCalledWith(tab, null)
  })

  it('開いたイベントでも、普通の投稿の created は読まない', async () => {
    await mountScreen('/events?tab=hosting')
    await emit({ type: 'created', post: post({ id: 100 }) })
    expect(eventsApi.fetchMyEvents).toHaveBeenCalledTimes(1)
  })

  it('updated は同じ場所で差し替え、一覧にないものは足さない', async () => {
    vi.mocked(eventsApi.fetchMyEvents).mockResolvedValue(
      eventPage([mine, eventPost({ id: 100, event: eventSummary({ title: '次のイベント' }) })]),
    )
    const { wrapper } = await mountScreen('/events')
    await emit({
      type: 'updated',
      post: eventPost({
        id: 99,
        event: eventSummary({ title: '直した', startsAt: '2028-01-01T00:00:00Z' }),
      }),
    })
    await emit({
      type: 'updated',
      post: eventPost({ id: 101, event: eventSummary({ title: '一覧にない' }) }),
    })
    expect(titles()).toEqual(['直した', '次のイベント'])
    expect(wrapper.findAllComponents(MyEventCard)).toHaveLength(2)
    expect(eventsApi.fetchMyEvents).toHaveBeenCalledTimes(1)
  })

  it('deleted はその1件だけ外す', async () => {
    await mountScreen('/events')
    await emit({ type: 'deleted', id: 100 })
    expect(titles()).toEqual(['1月の読書会'])
    await emit({ type: 'deleted', id: 99 })
    expect(titles()).toEqual([])
    expect(body().text()).toContain(tabs[0][2])
  })
})
