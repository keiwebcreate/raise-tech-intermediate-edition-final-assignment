import { describe, expect, it } from 'vitest'

import { COVER_COLORS, coverColor } from '@/features/books/coverColor'

// WCAG の明るさの比（白い文字と地の色）
function contrastWithWhite(hex: string) {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((start) => {
    const channel = parseInt(hex.slice(start, start + 2), 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05)
}

describe('coverColor', () => {
  it('同じ題名は、いつも同じ色', () => {
    expect(coverColor('星を継ぐもの')).toBe(coverColor('星を継ぐもの'))
    expect(COVER_COLORS).toContain(coverColor('星を継ぐもの'))
  })

  it('題名が違えば、いくつかの色に分かれる', () => {
    const colors = new Set(Array.from({ length: 50 }, (_, i) => coverColor(`本 ${i}`)))

    expect(colors.size).toBeGreaterThan(3)
  })

  it.each(COVER_COLORS)('%s は、白い文字と 4.5:1 以上', (color) => {
    expect(contrastWithWhite(color)).toBeGreaterThanOrEqual(4.5)
  })
})
