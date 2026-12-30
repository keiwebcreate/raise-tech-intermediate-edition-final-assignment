import { describe, expect, it } from 'vitest'

import {
  formatDeadline,
  formatEventPeriod,
  formatEventStart,
  formatExact,
  formatMonth,
  formatRelative,
} from '@/shared/date'

describe('formatMonth', () => {
  it.each([
    ['2026-12-01T00:00:00.000Z', '2026年12月'],
    // UTC では12月でも、日本時間では年が明けている
    ['2026-12-31T15:00:00.000Z', '2027年1月'],
  ])('%s は、日本時間の「%s」', (iso, expected) => {
    expect(formatMonth(iso)).toBe(expected)
  })
})

describe('イベントの日時（日本時間）', () => {
  it.each([
    ['2027-01-10T05:00:00Z', '2027-01-10T07:00:00Z', '2027年1月10日（日）14:00〜16:00'],
    [
      '2027-01-10T05:00:00Z',
      '2027-01-11T01:00:00Z',
      '2027年1月10日（日）14:00〜1月11日（月）10:00',
    ],
    [
      '2026-12-31T13:00:00Z',
      '2026-12-31T16:00:00Z',
      '2026年12月31日（木）22:00〜2027年1月1日（金）1:00',
    ],
    ['2027-01-09T23:05:00Z', '2027-01-10T00:00:00Z', '2027年1月10日（日）8:05〜9:00'],
  ])('%s から %s は %s', (starts, ends, expected) => {
    expect(formatEventPeriod(starts, ends)).toBe(expected)
  })
  it.each([
    ['2027-01-09T14:55:00Z', '1月9日（土）23:55'],
    ['2026-12-31T14:55:00Z', '2026年12月31日（木）23:55'],
  ])('締め切り %s は %s', (deadline, expected) => {
    expect(formatDeadline(deadline, '2027-01-10T05:00:00Z')).toBe(expected)
  })
})

describe('formatEventStart', () => {
  it.each([
    ['2027-01-10T05:00:00Z', '2027年1月10日（日）14:00'],
    ['2027-01-09T23:05:00Z', '2027年1月10日（日）8:05'], // 時の頭に 0 を付けない
    // UTC では 2026年でも、日本時間では年が明けている（0時台は「24時」にしない）
    ['2026-12-31T15:05:00Z', '2027年1月1日（金）0:05'],
  ])('%s は、日本時間の「%s」', (startsAt, expected) => {
    expect(formatEventStart(startsAt)).toBe(expected)
  })
})

describe('formatRelative', () => {
  const now = new Date('2026-12-27T03:00:00.000Z')
  const before = (seconds: number) => new Date(now.getTime() - seconds * 1000).toISOString()

  it.each([
    [-30, 'たった今'], // 端末の時計が遅れていて、未来になっても
    [0, 'たった今'],
    [59, 'たった今'],
    [60, '1分前'],
    [59 * 60 + 59, '59分前'],
    [60 * 60, '1時間前'],
    [24 * 60 * 60 - 1, '23時間前'],
    [24 * 60 * 60, '12月26日'],
  ])('%i 秒前は「%s」', (seconds, expected) => {
    expect(formatRelative(before(seconds), now)).toBe(expected)
  })

  it.each([
    // 日本時間の 2027年1月1日 0:00（UTC ではまだ 2026年）は、今年なので年を付けない
    ['2026-12-31T15:00:00.000Z', '1月1日'],
    // 日本時間の 2026年12月31日 23:59 は、去年なので年を付ける
    ['2026-12-31T14:59:00.000Z', '2026年12月31日'],
  ])('年の区切りは日本時間（%s は「%s」）', (iso, expected) => {
    expect(formatRelative(iso, new Date('2027-01-05T00:00:00.000Z'))).toBe(expected)
  })
})

describe('formatExact', () => {
  it.each([
    ['2026-12-27T05:05:00.000Z', '2026年12月27日 14:05'],
    ['2026-12-26T15:05:00.000Z', '2026年12月27日 00:05'], // 0時台は「24時」にしない
  ])('%s は、日本時間の「%s」', (iso, expected) => {
    expect(formatExact(iso)).toBe(expected)
  })
})
