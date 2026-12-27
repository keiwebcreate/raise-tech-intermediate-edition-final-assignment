import { describe, expect, it } from 'vitest'

import { formatMonth } from '@/shared/date'

describe('formatMonth', () => {
  it.each([
    ['2026-12-01T00:00:00.000Z', '2026年12月'],
    // UTC では12月でも、日本時間では年が明けている
    ['2026-12-31T15:00:00.000Z', '2027年1月'],
  ])('%s は、日本時間の「%s」', (iso, expected) => {
    expect(formatMonth(iso)).toBe(expected)
  })
})
