import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { hashtagNames, normalizeHashtagQuery, splitHashtags } from '../hashtagText'

// サーバーの HashtagText と同じ表で確かめる（npm test は frontend/ で動く）
const cases = JSON.parse(readFileSync('../backend/spec/fixtures/hashtag_cases.json', 'utf8')) as {
  names: [string, string[]][]
  queries: [string, string][]
}

const joined = (text: string) =>
  splitHashtags(text)
    .map((part) => part.text)
    .join('')

describe('hashtagText（ハッシュタグの決まり。サーバーと同じ）', () => {
  describe('そろえる前の280コードポイントの上限', () => {
    it.each(['a', '𠮷'].flatMap((letter) => [280, 281].map((count) => ({ letter, count }))))(
      '$letter と見えない文字を足した $count 文字の言葉',
      ({ letter, count }) => {
        const text = `#${letter}${'\u034F'.repeat(count - 1)}`
        expect(hashtagNames(text)).toEqual(count === 280 ? [letter] : [])
        expect(splitHashtags(text)).toEqual([{ text, hashtag: count === 280 ? letter : null }])
      },
    )

    it.each([280, 281])('%i文字の言葉を飛ばしても、前後をつなげると元に戻る', (count) => {
      const text = `前 #a${'\u034F'.repeat(count - 1)} 後 #SF`
      expect(joined(text)).toBe(text)
      expect(hashtagNames(text)).toEqual(count === 280 ? ['a', 'sf'] : ['sf'])
    })
  })

  it.each(cases.names)('%j の名前', (text, names) => {
    expect(hashtagNames(text)).toEqual(names)
  })

  it.each(cases.names)('%j は、分けてつなげると元に戻る', (text) => {
    expect(joined(text)).toBe(text)
  })

  it.each(cases.queries)('言葉 %j は %j', (text, query) => {
    expect(normalizeHashtagQuery(text)).toBe(query)
  })

  it('ハッシュタグの部分は、書いたままの文字と、そろえた名前を持つ', () => {
    expect(splitHashtags('読了 ＃ＳＦ！ #1')).toEqual([
      { text: '読了 ', hashtag: null },
      { text: '＃ＳＦ', hashtag: 'sf' },
      { text: '！ #1', hashtag: null },
    ])
  })

  it('同じハッシュタグは、2回ともリンクの部分になる', () => {
    const links = splitHashtags('#SF と #sf').filter((part) => part.hashtag !== null)

    expect(links.map((part) => part.text)).toEqual(['#SF', '#sf'])
  })

  it('空の本文は、部分がない', () => {
    expect(splitHashtags('')).toEqual([])
  })

  it('長い記号の並びでも、すぐに終わる', () => {
    const text = 'https://'.repeat(2000) + ' ' + '#'.repeat(20000) + 'a'.repeat(20000)
    const started = performance.now()

    hashtagNames(text)

    expect(performance.now() - started).toBeLessThan(500)
  })
})
