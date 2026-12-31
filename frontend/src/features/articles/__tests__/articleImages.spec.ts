import { describe, expect, it } from 'vitest'
import { articleImages, imageIndexOf } from '../articleImages'
import { articleDetail } from './fixtures'

describe('記事の画像の並び', () => {
  it.each([true, false])('見出し画像あり=%s、本文の順と保存されたキー・URLを保つ', (header) => {
    const article = articleDetail(header ? {} : { headerImageKey: null, headerImageUrl: null })
    const expected = [
      {
        type: 'image',
        key: 'articles/2026/12/a.webp',
        url: 'https://s3.example/articles/a.webp?signature=a',
      },
      {
        type: 'image',
        key: 'articles/2026/12/b.webp',
        url: 'https://s3.example/articles/b.webp?signature=b',
      },
    ]
    expect(articleImages(article)).toEqual(
      header
        ? [{ type: 'image', key: article.headerImageKey, url: article.headerImageUrl }, ...expected]
        : expected,
    )
    expect(imageIndexOf(article, 4)).toBe(header ? 1 : 0)
    expect(imageIndexOf(article, 5)).toBe(header ? 2 : 1)
  })

  it.each([true, false])('本文の画像が0枚（見出しあり=%s）', (header) => {
    const article = articleDetail({
      blocks: [],
      ...(header ? {} : { headerImageKey: null, headerImageUrl: null }),
    })
    expect(articleImages(article)).toHaveLength(header ? 1 : 0)
  })

  it.each([true, false])('段落・画像A・見出し・画像B の例（見出し画像あり=%s）', (header) => {
    const source = articleDetail()
    const article = articleDetail({
      blocks: [source.blocks[1]!, source.blocks[4]!, source.blocks[0]!, source.blocks[5]!],
      ...(header ? {} : { headerImageKey: null, headerImageUrl: null }),
    })
    expect(imageIndexOf(article, 3)).toBe(header ? 2 : 1)
  })
})
