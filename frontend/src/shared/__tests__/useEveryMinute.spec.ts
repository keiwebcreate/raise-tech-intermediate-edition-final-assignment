import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, type EffectScope } from 'vue'

import { useEveryMinute } from '../useEveryMinute'

describe('useEveryMinute', () => {
  let scope: EffectScope
  let hidden: boolean
  const ask = vi.fn<() => void>()

  beforeEach(() => {
    vi.useFakeTimers()
    ask.mockClear()
    hidden = false
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
    scope = effectScope()
    scope.run(() => useEveryMinute(ask))
  })
  afterEach(() => {
    scope.stop()
    vi.useRealTimers()
    Reflect.deleteProperty(document, 'hidden')
  })

  it('開始時は呼ばず、60秒ごとに1回呼ぶ', async () => {
    expect(ask).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(59_999)
    expect(ask).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(ask).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(ask).toHaveBeenCalledTimes(2)
  })

  it('隠れている間は呼ばず、見えたらすぐ1回呼ぶ', async () => {
    hidden = true
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(120_000)
    expect(ask).not.toHaveBeenCalled()
    hidden = false
    document.dispatchEvent(new Event('visibilitychange'))
    expect(ask).toHaveBeenCalledTimes(1)
  })

  it('スコープが終わったら、タイマーも visibilitychange も呼ばない', async () => {
    scope.stop()
    await vi.advanceTimersByTimeAsync(180_000)
    document.dispatchEvent(new Event('visibilitychange'))
    expect(ask).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })
})
