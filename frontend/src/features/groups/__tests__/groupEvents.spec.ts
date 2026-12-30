import { effectScope } from 'vue'
import { describe, expect, it, vi } from 'vitest'

import { emitGroupRefused, onGroupRefused } from '../groupEvents'

describe('groupEvents（#114 の 8・実装②）', () => {
  it('聞いている画面すべてに、断られたグループの id を知らせる', () => {
    const first = vi.fn<(id: number) => void>()
    const second = vi.fn<(id: number) => void>()
    const scope = effectScope()
    scope.run(() => {
      onGroupRefused(first)
      onGroupRefused(second)
    })

    emitGroupRefused(5)

    expect(first).toHaveBeenCalledExactlyOnceWith(5)
    expect(second).toHaveBeenCalledExactlyOnceWith(5)
    scope.stop()
  })

  it('画面を離れたら（スコープが終わったら）知らせない', () => {
    const listener = vi.fn<(id: number) => void>()
    const scope = effectScope()
    scope.run(() => onGroupRefused(listener))

    scope.stop()
    emitGroupRefused(5)

    expect(listener).not.toHaveBeenCalled()
  })
})
