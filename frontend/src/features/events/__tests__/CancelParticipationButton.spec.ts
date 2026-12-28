import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import CancelParticipationButton from '../CancelParticipationButton.vue'
import * as eventsApi from '../eventsApi'
import { eventDetail, eventSummary } from './fixtures'
import { deferred } from './myEventsFixtures'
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

describe('CancelParticipationButton', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    stubBrowserForVuetify()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-27T05:00:00Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  it.each([
    ['participating', 'open', '2027-01-09T14:55:00Z', '参加を取り消す', BEFORE],
    ['participating', 'closed', '2027-01-09T14:55:00Z', '参加を取り消す', AFTER],
    ['participating', 'open', '2026-12-27T05:00:00Z', '参加を取り消す', AFTER],
    [
      'waiting',
      'open',
      '2027-01-09T14:55:00Z',
      'キャンセル待ちを取り消す',
      'キャンセル待ちを取り消しますか？',
    ],
  ] as const)('%s・%s・締め切り%s の確認', async (myRole, status, deadlineAt, label, message) => {
    const { wrapper } = await mountPart(CancelParticipationButton, {
      postId: 99,
      event: eventSummary({ myRole, status, deadlineAt }),
    })
    expect(wrapper.get('[data-test="event-action"]').text()).toBe(label)
    await click('[data-test="event-action"]')
    expect(body().text()).toContain(message)
    const dialog = wrapper.getComponent(ConfirmDialog)
    expect(dialog.props('danger')).toBe(true)
    expect(dialog.props('confirmLabel')).toBe('取り消す')
    expect(dialog.props('cancelLabel')).toBe('戻る')
    expect(eventsApi.cancelParticipation).not.toHaveBeenCalled()
  })

  it('確認を開いてから時計が進んでも、確認の文を変えない', async () => {
    await mountPart(CancelParticipationButton, {
      postId: 99,
      event: eventSummary({ myRole: 'participating', deadlineAt: '2026-12-27T05:01:00Z' }),
    })
    await click('[data-test="event-action"]')
    vi.setSystemTime(new Date('2026-12-27T05:02:00Z'))
    await flushPromises()
    expect(body().text()).toContain(BEFORE)
    expect(body().text()).not.toContain(AFTER)
  })

  it.each(['participating', 'waiting'] as const)(
    '%s の成功の文と canceled の詳細',
    async (myRole) => {
      const result = eventDetail()
      vi.mocked(eventsApi.cancelParticipation).mockResolvedValue(result)
      const { wrapper, pinia } = await mountPart(CancelParticipationButton, {
        postId: 99,
        event: eventSummary({ myRole }),
      })
      await click('[data-test="event-action"]')
      await click('[data-test="confirm"]')
      expect(eventsApi.cancelParticipation).toHaveBeenCalledWith(99)
      expect(wrapper.emitted('canceled')).toEqual([[result]])
      expect(wrapper.emitted('failed')).toBeUndefined()
      expect(wrapper.getComponent(ConfirmDialog).props('modelValue')).toBe(false)
      expect(useSnackbarStore(pinia).message).toBe(
        myRole === 'participating' ? '参加を取り消しました' : 'キャンセル待ちを取り消しました',
      )
    },
  )

  it.each([
    [409, 'EVENT_STARTED', '開始したイベントは取り消し・変更できません'],
    [409, 'USER_CHANGED', '別のアカウントに切り替わっています。ページを読み込み直してください'],
    [404, 'POST_NOT_FOUND', 'この投稿は見つかりません'],
    [422, 'VALIDATION_ERROR', '取り消せません'],
    [500, 'INTERNAL_ERROR', '内部エラー'],
    [503, 'UNAVAILABLE', '内部エラー'],
    [null, 'NETWORK_ERROR', '通信に失敗しました'],
  ] as const)('%s %s の文と failed（削除などは使う側に任せる）', async (status, code, message) => {
    const error = new ApiError(status, code, message)
    vi.mocked(eventsApi.cancelParticipation).mockRejectedValue(error)
    const collected = collectPostEvents()
    try {
      const { wrapper, pinia } = await mountPart(CancelParticipationButton, {
        postId: 99,
        event: eventSummary({ myRole: 'participating' }),
      })
      await click('[data-test="event-action"]')
      await click('[data-test="confirm"]')
      expect(wrapper.emitted('failed')).toEqual([[error]])
      expect(wrapper.emitted('canceled')).toBeUndefined()
      expect(collected.events).toEqual([])
      expect(useSnackbarStore(pinia).message).toBe(
        status === null || status >= 500
          ? '取り消しに失敗しました。時間をおいて再度お試しください'
          : message,
      )
      expect(wrapper.getComponent(ConfirmDialog).props('modelValue')).toBe(false)
    } finally {
      collected.scope.stop()
    }
  })

  it('続けて確認しても送るのは1回で、返事まではボタンが無効', async () => {
    const pending = deferred<eventsApi.EventDetail>()
    vi.mocked(eventsApi.cancelParticipation).mockReturnValue(pending.promise)
    const { wrapper } = await mountPart(CancelParticipationButton, {
      postId: 99,
      event: eventSummary({ myRole: 'participating' }),
    })
    await click('[data-test="event-action"]')
    // disabled によるブラウザの抑止に加え、confirm が続けて来ても1回にする。
    const dialog = wrapper.getComponent(ConfirmDialog)
    dialog.vm.$emit('confirm')
    dialog.vm.$emit('confirm')
    await flushPromises()
    expect(eventsApi.cancelParticipation).toHaveBeenCalledTimes(1)
    expect(wrapper.get('[data-test="event-action"]').attributes('disabled')).toBeDefined()
    expect(dialog.props('loading')).toBe(true)
    expect(wrapper.emitted('canceled')).toBeUndefined()
    pending.resolve(eventDetail())
    await flushPromises()
    expect(wrapper.emitted('canceled')).toHaveLength(1)
  })

  it('戻るでは送らず、開いたボタンにフォーカスを戻す', async () => {
    const { wrapper } = await mountPart(CancelParticipationButton, {
      postId: 99,
      event: eventSummary({ myRole: 'waiting' }),
    })
    await click('[data-test="event-action"]')
    body().get<HTMLButtonElement>('[data-test="cancel"]').element.focus()
    await click('[data-test="cancel"]')
    expect(eventsApi.cancelParticipation).not.toHaveBeenCalled()
    expect(wrapper.getComponent(ConfirmDialog).props('modelValue')).toBe(false)
    expect(document.activeElement).toBe(wrapper.get('[data-test="event-action"]').element)
  })
})
