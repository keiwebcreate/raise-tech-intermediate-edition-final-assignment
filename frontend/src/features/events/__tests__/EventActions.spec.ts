import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import type { EffectScope } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import EventActions from '../EventActions.vue'
import type { EventDetail, EventRole, EventStatus } from '../eventsApi'
import * as eventsApi from '../eventsApi'
import { eventDetail } from './fixtures'
import { collectPostEvents, mountPart } from '../../posts/__tests__/mountPosts'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { body, click } from '../../../shared/__tests__/mountScreen'
import { ApiError } from '@/shared/api/errors'
import ConfirmDialog from '@/shared/ConfirmDialog.vue'
import { useSnackbarStore } from '@/shared/snackbarStore'

vi.mock('../eventsApi')

const BEFORE =
  '参加を取り消しますか？ 席はキャンセル待ちの人に回ります。申し込み直すと、空きがなければキャンセル待ちの最後になります'
const AFTER = '参加を取り消しますか？ 締め切りを過ぎているため、申し込み直しはできません'

describe('EventActions', () => {
  let scope: EffectScope | undefined
  beforeEach(() => {
    vi.resetAllMocks()
    stubBrowserForVuetify()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-27T05:00:00Z'))
  })
  afterEach(() => {
    scope?.stop()
    vi.useRealTimers()
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  const states: EventStatus[] = ['open', 'full', 'closed', 'ongoing', 'ended', 'canceled']
  const roles: (EventRole | null)[] = [null, 'participating', 'waiting', 'host']
  const labels = [
    ['参加する', '参加を取り消す', 'キャンセル待ちを取り消す', null],
    ['キャンセル待ちに申し込む', '参加を取り消す', 'キャンセル待ちを取り消す', null],
    [null, '参加を取り消す', 'キャンセル待ちを取り消す', null],
    [null, null, null, null],
    [null, null, null, null],
    [null, null, null, null],
  ]
  it.each(
    states.flatMap((status, s) =>
      roles.map((myRole, r) => ({ status, myRole, label: labels[s]?.[r] })),
    ),
  )('$status × $myRole のボタン', async ({ status, myRole, label }) => {
    const { wrapper } = await mountPart(EventActions, {
      postId: 83,
      event: eventDetail({ status, myRole }),
    })
    expect(wrapper.get('[data-test="event-actions"]').attributes('tabindex')).toBe('-1')
    const buttons = wrapper.findAll('[data-test="event-action"]')
    expect(buttons).toHaveLength(label === null ? 0 : 1)
    expect(buttons.map((button) => button.text())).toEqual(label === null ? [] : [label])
    expect(wrapper.text().includes('締め切りを過ぎたため、繰り上げはありません')).toBe(
      status === 'closed' && myRole === 'waiting',
    )
  })

  it.each([
    ['open', 'participating', null, '参加が決まりました'],
    ['full', 'participating', null, '参加が決まりました'],
    ['open', 'waiting', 3, 'キャンセル待ちに申し込みました（3番目）'],
    ['full', 'waiting', 3, 'キャンセル待ちに申し込みました（3番目）'],
  ] as const)(
    '%s から返事の %s に合わせて知らせる',
    async (status, myRole, myWaitingNumber, message) => {
      const result = eventDetail({ myRole, myWaitingNumber })
      vi.mocked(eventsApi.applyToEvent).mockResolvedValue(result)
      const { wrapper, pinia } = await mountPart(EventActions, {
        postId: 83,
        event: eventDetail({ status }),
      })
      await click('[data-test="event-action"]')
      expect(eventsApi.applyToEvent).toHaveBeenCalledWith(83)
      expect(wrapper.emitted('change')).toEqual([[result]])
      expect(useSnackbarStore(pinia).message).toBe(message)
    },
  )

  it.each([
    ['participating', 'open', '2027-01-09T14:55:00Z', BEFORE],
    ['participating', 'closed', '2027-01-09T14:55:00Z', AFTER],
    ['participating', 'open', '2026-12-27T05:00:00Z', AFTER],
    ['waiting', 'open', '2027-01-09T14:55:00Z', 'キャンセル待ちを取り消しますか？'],
    ['waiting', 'closed', '2026-12-27T05:00:00Z', 'キャンセル待ちを取り消しますか？'],
  ] as const)('%s・%s の取り消し確認', async (myRole, status, deadlineAt, message) => {
    const { wrapper } = await mountPart(EventActions, {
      postId: 83,
      event: eventDetail({ myRole, status, deadlineAt }),
    })
    await click('[data-test="event-action"]')
    expect(body().text()).toContain(message)
    const confirm = wrapper.getComponent(ConfirmDialog)
    expect(confirm.props('danger')).toBe(true)
    expect(confirm.props('confirmLabel')).toBe('取り消す')
    expect(confirm.props('cancelLabel')).toBe('戻る')
    expect(eventsApi.cancelParticipation).not.toHaveBeenCalled()
  })

  it('確認を開いた後に締め切りを過ぎても、確認の文は変わらない', async () => {
    await mountPart(EventActions, {
      postId: 83,
      event: eventDetail({ myRole: 'participating', deadlineAt: '2026-12-27T05:05:00Z' }),
    })
    await click('[data-test="event-action"]')
    expect(body().text()).toContain(BEFORE)
    vi.setSystemTime(new Date('2026-12-27T05:10:00Z'))
    await flushPromises()
    expect(body().text()).toContain(BEFORE)
    expect(body().text()).not.toContain(AFTER)
  })

  it('戻るでは送らず、確認を閉じてボタンにフォーカスを戻す', async () => {
    const { wrapper } = await mountPart(EventActions, {
      postId: 83,
      event: eventDetail({ myRole: 'participating' }),
    })
    await click('[data-test="event-action"]')
    body().get<HTMLButtonElement>('[data-test="cancel"]').element.focus()
    await click('[data-test="cancel"]')
    expect(eventsApi.cancelParticipation).not.toHaveBeenCalled()
    expect(wrapper.getComponent(ConfirmDialog).props('modelValue')).toBe(false)
    expect(document.activeElement).toBe(wrapper.get('[data-test="event-action"]').element)
  })

  it.each(['participating', 'waiting'] as const)(
    '%s の取り消しの成功を知らせ、返事を渡して確認を閉じる',
    async (myRole) => {
      const result = eventDetail()
      vi.mocked(eventsApi.cancelParticipation).mockResolvedValue(result)
      const { wrapper, pinia } = await mountPart(EventActions, {
        postId: 83,
        event: eventDetail({ myRole }),
      })
      await click('[data-test="event-action"]')
      await click('[data-test="confirm"]')
      expect(eventsApi.cancelParticipation).toHaveBeenCalledWith(83)
      expect(wrapper.emitted('change')).toEqual([[result]])
      expect(useSnackbarStore(pinia).message).toBe(
        myRole === 'participating' ? '参加を取り消しました' : 'キャンセル待ちを取り消しました',
      )
      expect(wrapper.getComponent(ConfirmDialog).props('modelValue')).toBe(false)
    },
  )

  it.each(['apply', 'cancel'] as const)(
    '%s は続けて押しても1回で、返事まで無効',
    async (operation) => {
      let finish!: (detail: EventDetail) => void
      const pending = new Promise<EventDetail>((resolve) => {
        finish = resolve
      })
      const send = operation === 'apply' ? eventsApi.applyToEvent : eventsApi.cancelParticipation
      vi.mocked(send).mockReturnValue(pending)
      const { wrapper } = await mountPart(EventActions, {
        postId: 83,
        event: eventDetail({ myRole: operation === 'cancel' ? 'participating' : null }),
      })
      await click('[data-test="event-action"]')
      if (operation === 'cancel') {
        await click('[data-test="confirm"]')
        await click('[data-test="confirm"]')
      } else await click('[data-test="event-action"]')
      expect(send).toHaveBeenCalledTimes(1)
      expect(wrapper.emitted('change')).toBeUndefined()
      expect(wrapper.get('[data-test="event-action"]').attributes('disabled')).toBeDefined()
      expect(
        operation === 'cancel' ? wrapper.getComponent(ConfirmDialog).props('loading') : true,
      ).toBe(true)
      finish(eventDetail())
      await flushPromises()
    },
  )

  const failures = [
    { status: 409, code: 'EVENT_CLOSED', message: '申し込みは締め切りました', stale: true },
    { status: 409, code: 'EVENT_CANCELED', message: 'このイベントは中止されました', stale: true },
    {
      status: 409,
      code: 'EVENT_STARTED',
      message: '開始したイベントは取り消し・変更できません',
      stale: true,
    },
    { status: 422, code: 'HOST_CANNOT_APPLY', message: '開催者は申し込みできません', stale: true },
    {
      status: 409,
      code: 'USER_CHANGED',
      message: '別のアカウントに切り替わりました',
      stale: false,
    },
    { status: 404, code: 'POST_NOT_FOUND', message: 'この投稿は見つかりません', stale: false },
    { status: 500, code: 'INTERNAL_ERROR', message: '内部エラー', stale: true },
    { status: 503, code: 'UNAVAILABLE', message: '内部エラー', stale: true },
    { status: null, code: 'NETWORK_ERROR', message: '通信エラー', stale: true },
  ]
  it.each(
    failures.flatMap((failure) =>
      ['apply', 'cancel'].map((operation) => ({ ...failure, operation })),
    ),
  )('$operation の $status $code', async ({ status, code, message, stale, operation }) => {
    const collected = collectPostEvents()
    scope = collected.scope
    const send = operation === 'apply' ? eventsApi.applyToEvent : eventsApi.cancelParticipation
    vi.mocked(send).mockRejectedValue(new ApiError(status, code, message))
    const { wrapper, pinia } = await mountPart(EventActions, {
      postId: 83,
      event: eventDetail({ myRole: operation === 'cancel' ? 'participating' : null }),
    })
    await click('[data-test="event-action"]')
    if (operation === 'cancel') await click('[data-test="confirm"]')
    const failed = `${operation === 'apply' ? '申し込み' : '取り消し'}に失敗しました。時間をおいて再度お試しください`
    expect(useSnackbarStore(pinia).message).toBe(
      status === null || status >= 500 ? failed : message,
    )
    expect(wrapper.emitted('stale') ?? []).toHaveLength(stale ? 1 : 0)
    expect(wrapper.emitted('change')).toBeUndefined()
    expect(collected.events).toEqual(code === 'POST_NOT_FOUND' ? [{ type: 'deleted', id: 83 }] : [])
    expect(
      operation === 'cancel' ? wrapper.getComponent(ConfirmDialog).props('modelValue') : false,
    ).toBe(false)
  })

  it.each(['body', 'actions', 'comment'] as const)(
    '返事が描画された後のフォーカス（%s）',
    async (position) => {
      let finish!: (detail: EventDetail) => void
      vi.mocked(eventsApi.applyToEvent).mockReturnValue(
        new Promise((resolve) => {
          finish = resolve
        }),
      )
      const { wrapper } = await mountPart(EventActions, { postId: 83, event: eventDetail() })
      await click('[data-test="event-action"]')
      const comment = document.createElement('textarea')
      document.body.append(comment)
      if (position === 'actions')
        wrapper.get<HTMLElement>('[data-test="event-actions"]').element.focus()
      if (position === 'comment') comment.focus()
      const result = eventDetail({ myRole: 'participating' })
      finish(result)
      await flushPromises()
      // 親が返事を反映してから移す。
      await wrapper.setProps({ event: result })
      await flushPromises()
      expect(document.activeElement).toBe(
        position === 'comment' ? comment : wrapper.get('[data-test="event-action"]').element,
      )
    },
  )

  it('確認の中にフォーカスがある取り消しでも、返事の反映後は新しいボタンへ戻す', async () => {
    let finish!: (event: EventDetail) => void
    vi.mocked(eventsApi.cancelParticipation).mockReturnValue(
      new Promise((resolve) => {
        finish = resolve
      }),
    )
    const { wrapper } = await mountPart(EventActions, {
      postId: 83,
      event: eventDetail({ myRole: 'participating' }),
    })
    await click('[data-test="event-action"]')
    body().get<HTMLButtonElement>('[data-test="confirm"]').element.focus()
    await click('[data-test="confirm"]')
    const result = eventDetail()
    finish(result)
    await flushPromises()
    await wrapper.setProps({ event: result })
    await flushPromises()
    expect(document.activeElement).toBe(wrapper.get('[data-test="event-action"]').element)
  })

  it('読み直しの返事までは移さず、操作がなくなったら外側にフォーカスする', async () => {
    vi.mocked(eventsApi.applyToEvent).mockRejectedValue(
      new ApiError(409, 'EVENT_CLOSED', '申し込みは締め切りました'),
    )
    const { wrapper } = await mountPart(EventActions, { postId: 83, event: eventDetail() })
    await click('[data-test="event-action"]')
    expect(document.activeElement).toBe(document.body)
    await wrapper.setProps({ event: eventDetail({ status: 'closed' }) })
    await flushPromises()
    expect(document.activeElement).toBe(wrapper.get('[data-test="event-actions"]').element)
  })

  describe('送信中に読み直しで立場が替わったとき', () => {
    function pendingReply() {
      let resolve!: (event: EventDetail) => void
      let reject!: (error: ApiError) => void
      const promise = new Promise<EventDetail>((done, fail) => {
        resolve = done
        reject = fail
      })
      return { promise, resolve, reject }
    }

    async function startCancel() {
      const reply = pendingReply()
      vi.mocked(eventsApi.cancelParticipation).mockReturnValueOnce(reply.promise)
      const mounted = await mountPart(EventActions, {
        postId: 83,
        event: eventDetail({ status: 'open', myRole: 'participating' }),
      })
      await click('[data-test="event-action"]')
      await click('[data-test="confirm"]')
      expect(eventsApi.cancelParticipation).toHaveBeenCalledExactlyOnceWith(83)
      await mounted.wrapper.setProps({ event: eventDetail({ status: 'open', myRole: null }) })
      await flushPromises()
      return { ...mounted, reply }
    }

    async function startApply() {
      const reply = pendingReply()
      vi.mocked(eventsApi.applyToEvent).mockReturnValueOnce(reply.promise)
      const mounted = await mountPart(EventActions, {
        postId: 83,
        event: eventDetail({ status: 'open', myRole: null }),
      })
      await click('[data-test="event-action"]')
      expect(eventsApi.applyToEvent).toHaveBeenCalledExactlyOnceWith(83)
      await mounted.wrapper.setProps({
        event: eventDetail({ status: 'open', myRole: 'participating' }),
      })
      await flushPromises()
      return { ...mounted, reply }
    }

    it('取り消しの返事を待つ間に未参加へ替わっても、申し込みを送れない', async () => {
      vi.mocked(eventsApi.applyToEvent).mockResolvedValue(eventDetail({ myRole: 'participating' }))
      const { wrapper, reply } = await startCancel()
      try {
        const buttons = wrapper
          .findAll<HTMLButtonElement>('button')
          .filter((button) => button.isVisible() && button.text() === '参加する')
        // 非表示・無効のどちらでもよい。実際に押せた場合もAPIが送られないことを見る。
        for (const button of buttons) button.element.click()
        await flushPromises()
        expect(eventsApi.applyToEvent).not.toHaveBeenCalled()
        expect(buttons.some((button) => !button.element.disabled)).toBe(false)
      } finally {
        reply.resolve(eventDetail())
        await flushPromises()
      }
    })

    it.each(['成功', '通信の失敗'] as const)(
      '取り消しが%sで終わったら、読み直した未参加の状態で参加できる',
      async (result) => {
        const { wrapper, reply } = await startCancel()
        if (result === '成功') reply.resolve(eventDetail())
        else reply.reject(new ApiError(null, 'NETWORK_ERROR', '通信エラー'))
        await flushPromises()
        vi.mocked(eventsApi.applyToEvent).mockResolvedValueOnce(
          eventDetail({ myRole: 'participating' }),
        )
        const button = wrapper
          .findAll<HTMLButtonElement>('button')
          .find((button) => button.isVisible() && button.text() === '参加する')
        expect(button).toBeDefined()
        expect(button!.element.disabled).toBe(false)
        button!.element.click()
        await flushPromises()
        expect(eventsApi.applyToEvent).toHaveBeenCalledExactlyOnceWith(83)
      },
    )

    it('申し込みの返事を待つ間に参加予定へ替わっても、取り消しの確認を開けない', async () => {
      const { wrapper, reply } = await startApply()
      try {
        const buttons = wrapper
          .findAll<HTMLButtonElement>('button')
          .filter((button) => button.isVisible() && button.text() === '参加を取り消す')
        for (const button of buttons) button.element.click()
        await flushPromises()
        expect(
          body()
            .findAll('[role="dialog"]')
            .filter((dialog) => dialog.isVisible()),
        ).toHaveLength(0)
        expect(eventsApi.cancelParticipation).not.toHaveBeenCalled()
        expect(buttons.some((button) => !button.element.disabled)).toBe(false)
      } finally {
        reply.resolve(eventDetail({ myRole: 'participating' }))
        await flushPromises()
      }
    })

    it.each(['成功', '通信の失敗'] as const)(
      '申し込みが%sで終わったら、読み直した参加予定の状態で取り消せる',
      async (result) => {
        const { wrapper, reply } = await startApply()
        if (result === '成功') reply.resolve(eventDetail({ myRole: 'participating' }))
        else reply.reject(new ApiError(null, 'NETWORK_ERROR', '通信エラー'))
        await flushPromises()
        vi.mocked(eventsApi.cancelParticipation).mockResolvedValueOnce(eventDetail())
        const button = wrapper
          .findAll<HTMLButtonElement>('button')
          .find((button) => button.isVisible() && button.text() === '参加を取り消す')
        expect(button).toBeDefined()
        expect(button!.element.disabled).toBe(false)
        button!.element.click()
        await flushPromises()
        expect(
          body()
            .findAll('[role="dialog"]')
            .filter((dialog) => dialog.isVisible()),
        ).toHaveLength(1)
        expect(eventsApi.cancelParticipation).not.toHaveBeenCalled()
        await click('[data-test="confirm"]')
        expect(eventsApi.cancelParticipation).toHaveBeenCalledExactlyOnceWith(83)
      },
    )

    it('取り消し中に未参加へ替わっても、成功のchangeを1回届ける', async () => {
      const { wrapper, reply } = await startCancel()
      expect(wrapper.emitted('change')).toBeUndefined()
      const result = eventDetail({ status: 'open', myRole: null })
      reply.resolve(result)
      await flushPromises()
      expect(wrapper.emitted('change')).toEqual([[result]])
    })

    it('取り消し中に未参加へ替わっても、404 POST_NOT_FOUNDのdeletedを届ける', async () => {
      const collected = collectPostEvents()
      scope = collected.scope
      const { wrapper, reply } = await startCancel()
      expect(collected.events).toEqual([])
      reply.reject(new ApiError(404, 'POST_NOT_FOUND', 'この投稿は見つかりません'))
      await flushPromises()
      expect(collected.events).toEqual([{ type: 'deleted', id: 83 }])
      expect(wrapper.emitted('change')).toBeUndefined()
    })
  })
})
