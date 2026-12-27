import { describe, expect, it } from 'vitest'

import { countCharacters, trimContent } from '@/shared/text'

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

// サーバーの User.trim（[[:space:]]）と同じ範囲を取る
describe('trimContent', () => {
  it.each([
    ['前後の半角の空白と改行', '  \n本文\r\n\t ', '本文'],
    ['全角の空白', '　本文　', '本文'],
    ['全角の空白だけ', '　　', ''],
    ['途中の改行と空白は残す', 'a \n\n b', 'a \n\n b'],
    ['U+0085（改行の一種）も取る', '\u0085本文\u0085', '本文'],
    ['U+FEFF は空白ではないので残す', '\uFEFF', '\uFEFF'],
  ])('%s', (_name, text, expected) => {
    expect(trimContent(text)).toBe(expected)
  })
})
