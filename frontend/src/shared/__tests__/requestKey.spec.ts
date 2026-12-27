import { afterEach, describe, expect, it, vi } from 'vitest'

import { createRequestKey } from '@/shared/requestKey'

describe('送り直しの番号', () => {
  afterEach(() => vi.restoreAllMocks())

  it('同じ内容の別のオブジェクトなら、同じ小文字16進32文字の番号', () => {
    const keys = createRequestKey()
    const first = keys.keyFor({ content: '本文', media: ['a'] })
    expect(first).toMatch(/^[0-9a-f]{32}$/)
    expect(keys.keyFor({ content: '本文', media: ['a'] })).toBe(first)
  })

  it.each([
    { content: '別の本文', bookId: 1, media: ['a'] },
    { content: '本文', bookId: 2, media: ['a'] },
    { content: '本文', bookId: 1, media: ['b'] },
  ])('内容が変われば新しい番号（%o）', (changed) => {
    const keys = createRequestKey()
    const first = keys.keyFor({ content: '本文', bookId: 1, media: ['a'] })
    const next = keys.keyFor(changed)
    expect(next).toMatch(/^[0-9a-f]{32}$/)
    expect(next).not.toBe(first)
  })

  it('clear のあとと別の入力欄は、同じ内容でも新しい番号', () => {
    const keys = createRequestKey()
    const first = keys.keyFor('本文')
    keys.clear()
    expect(keys.keyFor('本文')).not.toBe(first)
    expect(createRequestKey().keyFor('本文')).not.toBe(first)
  })

  it('randomUUID が使えなくても getRandomValues で番号を作る', () => {
    vi.spyOn(crypto, 'randomUUID').mockImplementation(() => {
      throw new Error('LAN の http では使えない')
    })
    const random = vi.spyOn(crypto, 'getRandomValues')
    expect(createRequestKey().keyFor(null)).toMatch(/^[0-9a-f]{32}$/)
    expect(random).toHaveBeenCalled()
  })
})
