import { afterEach, describe, expect, it, vi } from 'vitest'

import { readLastTab, saveLastTab } from '../lastTab'

describe('前に見ていたタブ（timeline.md 3章）', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
  })

  it('利用者ごとに覚える。はじめは「すべて」', () => {
    expect(readLastTab(1)).toBe('all')

    saveLastTab(1, 'following')

    expect(readLastTab(1)).toBe('following')
    expect(readLastTab(2)).toBe('all')
    expect(localStorage.getItem('hontomo:timeline-tab:1')).toBe('following')
  })

  it('知らない値は「すべて」', () => {
    localStorage.setItem('hontomo:timeline-tab:1', 'unknown')

    expect(readLastTab(1)).toBe('all')
  })

  it('localStorage が使えなくても、例外を出さない', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full')
    })

    expect(() => saveLastTab(1, 'following')).not.toThrow()
    expect(readLastTab(1)).toBe('all')
  })

  it.each(['all', 'following', 'groups'] as const)('%s を保存して読み直せる', (tab) => {
    saveLastTab(1, tab)
    expect(readLastTab(1)).toBe(tab)
    expect(readLastTab(2)).toBe('all')
  })
})
