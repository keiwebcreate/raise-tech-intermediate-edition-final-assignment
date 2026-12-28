import { describe, expect, it } from 'vitest'
import type { EventRole, EventStatus } from '../eventsApi'
import {
  actionFor,
  cancelMessage,
  countText,
  roleText,
  statusText,
  canEdit,
  canCallOff,
} from '../eventStatus'
import { eventSummary } from './fixtures'

const now = new Date('2026-12-27T05:00:00Z')
export const BEFORE =
  '参加を取り消しますか？ 席はキャンセル待ちの人に回ります。申し込み直すと、空きがなければキャンセル待ちの最後になります'
export const AFTER = '参加を取り消しますか？ 締め切りを過ぎているため、申し込み直しはできません'

describe('イベントの状態と立場', () => {
  it.each(
    (['open', 'full', 'closed', 'ongoing', 'ended', 'canceled'] as const).flatMap((status) =>
      (['host', 'participating', 'waiting'] as const).map((myRole) => ({ status, myRole })),
    ),
  )('$status × $myRole の立場（終了・中止なら参加者）', ({ status, myRole }) => {
    const expected =
      myRole === 'host'
        ? '開催者'
        : myRole === 'waiting'
          ? 'キャンセル待ち（3番目）'
          : status === 'ended' || status === 'canceled'
            ? '参加者'
            : '参加予定'
    expect(roleText(eventSummary({ status, myRole, myWaitingNumber: 3 }))).toBe(expected)
  })
  it.each([
    ['open', true, true],
    ['full', true, true],
    ['closed', true, true],
    ['ongoing', false, true],
    ['ended', false, false],
    ['canceled', false, false],
  ] as const)('%s の編集=%s・中止=%s は立場によらない', (status, edit, callOff) => {
    for (const myRole of [null, 'host', 'participating', 'waiting'] as const) {
      const event = eventSummary({ status, myRole })
      expect(canEdit(event)).toBe(edit)
      expect(canCallOff(event)).toBe(callOff)
    }
  })
  it.each([
    ['open', 3, 0, '残り3席'],
    ['full', 6, 2, '満席（キャンセル待ち 2人）'],
    ['full', 6, 0, '満席'],
    ['closed', 3, 0, '締め切り'],
    ['closed', 6, 0, '締め切り（満席）'],
    ['closed', 7, 0, '締め切り（満席）'],
    ['ongoing', 6, 0, '開催中'],
    ['ended', 6, 0, '終了'],
    ['canceled', 6, 0, '中止'],
  ] as const)('%s・参加%d・待ち%d の状態の文字', (status, participantCount, waitingCount, text) => {
    expect(statusText(eventSummary({ status, participantCount, waitingCount }))).toBe(text)
  })

  it.each(['open', 'full', 'closed', 'ongoing', 'ended', 'canceled'] as const)(
    '%s の人数',
    (status) => {
      expect(countText(eventSummary({ status, participantCount: status === 'open' ? 3 : 6 }))).toBe(
        status === 'open' ? '（参加 3/6人）' : '参加 6/6人',
      )
    },
  )

  it.each([
    ['host', '開催者'],
    ['participating', '参加予定'],
    ['waiting', 'キャンセル待ち（3番目）'],
    [null, ''],
  ] as const)('%s の立場の文字', (myRole, text) => {
    expect(
      roleText(eventSummary({ myRole, myWaitingNumber: myRole === 'waiting' ? 3 : null })),
    ).toBe(text)
  })

  const states: EventStatus[] = ['open', 'full', 'closed', 'ongoing', 'ended', 'canceled']
  const roles: (EventRole | null)[] = [null, 'participating', 'waiting', 'host']
  const expected = [
    ['apply', 'cancel', 'cancelWaiting', null],
    ['waitlist', 'cancel', 'cancelWaiting', null],
    [null, 'cancel', 'cancelWaiting', null],
    [null, null, null, null],
    [null, null, null, null],
    [null, null, null, null],
  ]
  it.each(
    states.flatMap((status, s) =>
      roles.map((myRole, r) => ({ status, myRole, result: expected[s]?.[r] })),
    ),
  )('$status × $myRole の操作は $result', ({ status, myRole, result }) => {
    expect(actionFor(eventSummary({ status, myRole }))).toBe(result)
  })

  it.each([
    ['participating', 'open', '2027-01-09T14:55:00Z', BEFORE],
    ['participating', 'closed', '2027-01-09T14:55:00Z', AFTER],
    ['participating', 'open', '2026-12-27T05:00:00Z', AFTER],
    ['participating', 'open', '2026-12-27T04:59:59Z', AFTER],
    ['waiting', 'open', '2027-01-09T14:55:00Z', 'キャンセル待ちを取り消しますか？'],
    ['waiting', 'closed', '2026-12-27T04:00:00Z', 'キャンセル待ちを取り消しますか？'],
  ] as const)('%s・%s・締め切り%s の確認', (myRole, status, deadlineAt, text) => {
    expect(cancelMessage(eventSummary({ myRole, status, deadlineAt }), now)).toBe(text)
  })
})
