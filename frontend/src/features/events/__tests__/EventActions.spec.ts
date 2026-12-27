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
})
