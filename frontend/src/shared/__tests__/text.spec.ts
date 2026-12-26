import { describe, expect, it } from 'vitest'

import { countCharacters } from '@/shared/text'

describe('countCharacters', () => {
  it('空の文字は 0', () => {
    expect(countCharacters('')).toBe(0)
  })

  it('日本語は1文字を1と数える', () => {
    expect(countCharacters('ほんとも')).toBe(4)
  })

  it('絵文字も1文字と数える（サーバー・DB と同じ数え方）', () => {
    expect(countCharacters('本📚')).toBe(2)
  })

  it('改行も1文字と数える', () => {
    expect(countCharacters('a\nb')).toBe(3)
  })
})
