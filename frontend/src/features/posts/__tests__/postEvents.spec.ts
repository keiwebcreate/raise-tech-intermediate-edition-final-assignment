import { effectScope } from 'vue'
import { describe, expect, it, vi } from 'vitest'

import { emitPostEvent, onPostEvent, type PostEvent } from '@/features/posts/postEvents'
import { post } from './fixtures'

const created: PostEvent = { type: 'created', post: post() }

describe('postEvents', () => {
  it('聞いている画面すべてに知らせる', () => {
    const first = vi.fn<(event: PostEvent) => void>()
    const second = vi.fn<(event: PostEvent) => void>()
    const scope = effectScope()
    scope.run(() => {
      onPostEvent(first)
      onPostEvent(second)
    })

    emitPostEvent(created)

    expect(first).toHaveBeenCalledWith(created)
    expect(second).toHaveBeenCalledWith(created)
    scope.stop()
  })

  it('画面を離れたら（スコープが終わったら）知らせない', () => {
    const listener = vi.fn<(event: PostEvent) => void>()
    const scope = effectScope()
    scope.run(() => onPostEvent(listener))

    scope.stop()
    emitPostEvent(created)

    expect(listener).not.toHaveBeenCalled()
  })
})
